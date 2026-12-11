-- بلاغ تعطل القسم يطلب المبنى والدور مثل البلاغ العادي. المكان يبقى اختيارياً.

create or replace function public.guard_new_ticket()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  me public.profiles;
  existing bigint;
  building text;
  floor text;
  place text;
begin
  if auth.uid() is null then
    return new;
  end if;
  select * into me from public.profiles where id = auth.uid();
  if me.id is null then
    raise exception 'الحساب غير موجود.';
  end if;
  if me.is_approved is false then
    raise exception 'الحساب بانتظار الاعتماد.';
  end if;
  if new.user_id is distinct from me.id then
    raise exception 'البلاغ يُفتح باسم صاحبه فقط.';
  end if;
  if length(btrim(coalesce(new.title, ''))) < 5 then
    raise exception 'اكتب وصف المشكلة في 5 أحرف على الأقل.';
  end if;

  new.title := btrim(new.title);
  new.status := 'مفتوحة';
  new.assigned_technician := null;
  new.resolution := null;
  new.rating := null;
  new.rating_reason := null;
  new.cancel_reason := null;
  new.resolved_at := null;
  new.closed_at := null;
  new.department := 'الدعم التقني';
  new.affected_department := me.department;
  new.site_place := nullif(btrim(coalesce(new.site_place, '')), '');
  new.device_number := nullif(btrim(coalesce(new.device_number, '')), '');
  new.priority := case when new.priority = 'عاجل' then 'عاجل' else 'عادي' end;

  if new.is_outage then
    if me.role <> 'department_head' then
      raise exception 'بلاغ القسم يفتحه رئيس القسم فقط.';
    end if;
    if me.department is null then
      raise exception 'حدد قسمك قبل فتح بلاغ قسم.';
    end if;
    select ticket_number into existing
    from public.tickets
    where is_outage
      and affected_department = me.department
      and status in ('مفتوحة', 'قيد المعالجة', 'بانتظار الموظف')
    limit 1;
    if existing is not null then
      raise exception 'يوجد بلاغ قسم مفتوح لقسمك برقم #%. تابعه بدل فتح بلاغ جديد.', existing;
    end if;
    building := btrim(coalesce((regexp_match(coalesce(new.site_place, ''), 'المبنى: ([^·]+)'))[1], ''));
    floor := btrim(coalesce((regexp_match(coalesce(new.site_place, ''), 'الدور: ([^·]+)'))[1], ''));
    if length(building) < 1 or length(floor) < 1 then
      raise exception 'المبنى والدور حقول إلزامية.';
    end if;
    new.is_private := false;
    new.priority := 'عاجل';
    new.priority_reason := coalesce(nullif(btrim(coalesce(new.priority_reason, '')), ''), 'القسم متعطل');
    new.fault_type := coalesce(nullif(btrim(coalesce(new.fault_type, '')), ''), 'شبكة');
  else
    new.is_outage := false;
    if new.priority = 'عاجل' and length(btrim(coalesce(new.priority_reason, ''))) < 3 then
      raise exception 'البلاغ العاجل يحتاج سبب وقوف الشغل.';
    end if;
    if new.priority = 'عادي' then
      new.priority_reason := null;
    end if;
    building := btrim(coalesce((regexp_match(coalesce(new.site_place, ''), 'المبنى: ([^·]+)'))[1], ''));
    floor := btrim(coalesce((regexp_match(coalesce(new.site_place, ''), 'الدور: ([^·]+)'))[1], ''));
    place := btrim(coalesce((regexp_match(coalesce(new.site_place, ''), 'المكان: ([^·]+)'))[1], ''));
    if length(building) < 1 or length(floor) < 1 or length(place) < 1 then
      raise exception 'المبنى والدور والمكان حقول إلزامية.';
    end if;
  end if;

  if coalesce(new.fault_type, '') not in ('طابعة', 'شبكة', 'حساب', 'جهاز', 'برامج', 'أخرى') then
    raise exception 'اختر نوع العطل.';
  end if;
  return new;
end;
$$;
