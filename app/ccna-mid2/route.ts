import { serveCcnaMid2File } from "./serve";

export async function GET() {
  return serveCcnaMid2File("index.html");
}