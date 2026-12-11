-- رئيس القسم يترك ملاحظة للفني دون تغيير الحالة.
-- القسم الواحد له رئيس واحد بين الحسابات غير المحذوفة.

drop policy if exists ticket_notes_select on public.ticket_notes;
create policy ticket_notes_select on public.ticket_notes
  for select to authenticated
  using (
    exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and (
          (p.role in ('technician', 'manager') and ticket_notes.audience = 'staff')
          or (p.role = 'admin')
          or (
            p.role = 'department_head'
            and ticket_notes.audience = 'staff'
            and exists (
              select 1
              from public.tickets t
              where t.id = ticket_notes.ticket_id
                and public.can_view_ticket(t.user_id, t.department, t.affected_department, t.is_private, t.is_outage)
            )
          )
        )
    )
  );

create or replace function public.ticket_action(ticket uuid, action text, payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.tickets;
  me public.profiles;
  reason text := btrim(coalesce(payload->>'reason', ''));
  staff boolean;
  actor text;
  note_audience text;
  note_body text;
begin
  perform set_config('sanad.source', case when payload->>'via' = 'sanad' then 'سند' else 'يدوي' end, true);
  select * into me from public.profiles where id = auth.uid();
  if me.id is null then
    raise exception 'يلزم تسجيل الدخول.';
  end if;
  if me.is_approved is false then
    raise exception 'الحساب بانتظار الاعتماد.';
  end if;
  if me.must_change_password is true then
    raise exception 'يجب تغيير كلمة المرور قبل استخدام سند.';
  end if;
  select * into row from public.tickets where id = ticket;
  if row.id is null
     or not public.can_view_ticket(row.user_id, row.department, row.affected_department, row.is_private, row.is_outage) then
    raise exception 'البلاغ غير متاح.';
  end if;
  staff := me.role in ('admin', 'technician', 'manager');
  actor := coalesce(me.full_name, 'مستخدم');

  if action = 'cancel' then
    update public.tickets set status = 'ملغاة', cancel_reason = reason where id = ticket;
  elsif action = 'confirm' then
    if row.user_id <> me.id then
      raise exception 'تأكيد الإغلاق لصاحب البلاغ.';
    end if;
    update public.tickets set status = 'مغلقة' where id = ticket;
  elsif action = 'reopen' then
    if length(reason) < 3 then
      raise exception 'اكتب سبب الفتح.';
    end if;
    if row.status not in ('منجزة', 'مغلقة') then
      raise exception 'فتح البلاغ يكون بعد إنجازه أو إغلاقه.';
    end if;
    if me.role = 'admin' then
      if not public.admin_can('tickets') then
        raise exception 'لا تملك صلاحية البلاغات.';
      end if;
    elsif me.role = 'department_head' then
      if not public.can_view_ticket(row.user_id, row.department, row.affected_department, row.is_private, row.is_outage) then
        raise exception 'إعادة الفتح لبلاغات قسمك غير الخاصة.';
      end if;
    else
      raise exception 'فتح البلاغ لرئيس القسم أو مدير النظام.';
    end if;
    update public.tickets set status = 'مفتوحة', reopen_reason = reason where id = ticket;
    update public.ticket_events set note = 'سبب الفتح: ' || reason
    where id = (select id from public.ticket_events where ticket_id = ticket order by created_at desc limit 1);
  elsif action = 'claim' then
    if me.role not in ('technician', 'manager') then
      raise exception 'الاستلام للفني.';
    end if;
    if row.assigned_technician is not null then
      raise exception 'البلاغ مع فني.';
    end if;
    if row.status <> 'مفتوحة' then
      raise exception 'يُستلم البلاغ وهو مفتوح.';
    end if;
    update public.tickets set status = 'قيد المعالجة', assigned_technician = me.id::text where id = ticket;
  elsif action = 'status' then
    if not staff then
      raise exception 'تغيير الحالة للفني أو لمدير النظام.';
    end if;
    update public.tickets
      set status = payload->>'status',
          resolution = case
            when payload->>'status' = 'منجزة' then coalesce(nullif(btrim(coalesce(payload->>'resolution', '')), ''), resolution)
            else resolution
          end
      where id = ticket;
  elsif action = 'assign' then
    if me.role <> 'admin' or not public.admin_can('tickets') then
      raise exception 'التعيين لمدير النظام.';
    end if;
    if coalesce(payload->>'technician_id', '') = '' then
      raise exception 'اختر الفني.';
    end if;
    if row.status in ('منجزة', 'مغلقة', 'ملغاة') then
      raise exception 'لا يُعيَّن فني على بلاغ منتهٍ.';
    end if;
    update public.tickets
      set assigned_technician = payload->>'technician_id',
          status = case when status = 'مفتوحة' then 'قيد المعالجة' else status end
      where id = ticket;
  elsif action = 'priority' then
    if not staff then
      raise exception 'تعديل الأهمية للفني أو لمدير النظام.';
    end if;
    update public.tickets
      set priority = payload->>'priority',
          priority_reason = case
            when payload->>'priority' = 'عاجل' then coalesce(nullif(reason, ''), priority_reason)
            else priority_reason
          end
      where id = ticket;
    insert into public.ticket_events (ticket_id, actor_name, from_status, to_status, note)
    values (ticket, actor, row.status, row.status, 'الأهمية: ' || coalesce(payload->>'priority', ''));
  elsif action = 'fault' then
    if not staff then
      raise exception 'تعديل نوع العطل للفني أو لمدير النظام.';
    end if;
    update public.tickets set fault_type = payload->>'fault_type' where id = ticket;
    insert into public.ticket_events (ticket_id, actor_name, from_status, to_status, note)
    values (ticket, actor, row.status, row.status, 'نوع العطل: ' || coalesce(payload->>'fault_type', ''));
  elsif action = 'note' then
    if not staff then
      raise exception 'الملاحظة الداخلية للفني ومدير النظام.';
    end if;
    note_body := btrim(coalesce(payload->>'body', ''));
    if length(note_body) < 2 then
      raise exception 'اكتب الملاحظة.';
    end if;
    note_audience := case when coalesce(payload->>'audience', '') = 'admin' then 'admin' else 'staff' end;
    if note_body like '⟦admin⟧%' then
      note_body := regexp_replace(note_body, '^⟦admin⟧', '');
      note_audience := 'admin';
    end if;
    insert into public.ticket_notes (ticket_id, author_name, body, audience)
    values (ticket, coalesce(me.full_name, 'فني'), note_body, note_audience);
    insert into public.ticket_events (ticket_id, actor_name, from_status, to_status, note)
    values (
      ticket,
      actor,
      row.status,
      row.status,
      case when note_audience = 'admin' then 'ملاحظة داخلية · مدير النظام' else 'ملاحظة داخلية · الفريق' end
    );
  elsif action = 'head_note' then
    if me.role <> 'department_head' then
      raise exception 'هذه الملاحظة لرئيس القسم.';
    end if;
    if row.is_private then
      raise exception 'البلاغ الخاص لا تصله ملاحظة رئيس القسم.';
    end if;
    if row.status = 'ملغاة' then
      raise exception 'البلاغ الملغى لا تصله ملاحظة.';
    end if;
    note_body := btrim(coalesce(payload->>'body', ''));
    if length(note_body) < 2 then
      raise exception 'اكتب الملاحظة.';
    end if;
    insert into public.ticket_notes (ticket_id, author_name, body, audience)
    values (ticket, coalesce(me.full_name, 'رئيس القسم'), note_body, 'staff');
    insert into public.ticket_events (ticket_id, actor_name, from_status, to_status, note)
    values (ticket, actor, row.status, row.status, 'ملاحظة من رئيس القسم');
  else
    raise exception 'إجراء غير معروف.';
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.guard_one_department_head()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role = 'department_head' and new.deleted_at is null then
    if exists (
      select 1
      from public.profiles
      where role = 'department_head'
        and deleted_at is null
        and department = new.department
        and id is distinct from new.id
    ) then
      raise exception 'قسم % له رئيس بالفعل. القسم الواحد له رئيس واحد.', new.department;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_one_department_head on public.profiles;
create trigger profiles_one_department_head
  before insert or update of role, department, deleted_at on public.profiles
  for each row
  execute function public.guard_one_department_head();

do $$
begin
  if not exists (
    select 1
    from public.profiles
    where role = 'department_head'
      and deleted_at is null
    group by department
    having count(*) > 1
  ) then
    create unique index if not exists profiles_one_head_per_department
      on public.profiles (department)
      where role = 'department_head' and deleted_at is null;
  end if;
end $$;
