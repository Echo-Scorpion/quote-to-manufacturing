// This process receives one packet per line. No expected answers or case
// categories are sent. It reports only the public status for each packet.
import { createInterface } from 'node:readline';
import { compare } from '../lib/compare.mjs';
import { parsePacket } from '../lib/json.mjs';
for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
  console.log(compare(parsePacket(line)).status);
}
