import { serveCcnaMid2File } from "../serve";

export async function GET(
  _request: Request,
  context: { params: Promise<{ file: string }> }
) {
  const { file } = await context.params;
  return serveCcnaMid2File(file);
}