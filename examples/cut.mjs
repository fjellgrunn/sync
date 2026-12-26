import { createInterface } from "node:readline";
import { failedTests } from "../dist/index.js";
for await (const line of createInterface({ input: process.stdin })) {
  try {
    console.log(JSON.stringify(failedTests(JSON.parse(line))));
  } catch {
    console.log('{"error":"invalid"}');
  }
}
