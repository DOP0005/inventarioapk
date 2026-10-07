import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';import{sha256}from'@noble/hashes/sha2.js';import{bytesToHex,utf8ToBytes}from'@noble/hashes/utils.js';
export async function derivePinHash(pin:string,salt:string,iterations=120_000){return bytesToHex(await pbkdf2Async(sha256,utf8ToBytes(pin),utf8ToBytes(salt),{c:iterations,dkLen:32}));}
