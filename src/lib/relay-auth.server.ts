import {createHash,createHmac,timingSafeEqual,randomBytes} from 'node:crypto';
export type SignedRelayRequest={appId:string;tenantId:string;installationId:string;timestamp:number;nonce:string;payloadHash:string};
export function relayPayloadHash(payload:unknown){return createHash('sha256').update(JSON.stringify(payload??null)).digest('hex');}
export function relaySignature(secret:string,request:SignedRelayRequest){const c=[request.appId,request.tenantId,request.installationId,request.timestamp,request.nonce,request.payloadHash].join('.');return createHmac('sha256',secret).update(c).digest('hex');}
export function verifyRelayRequest(secret:string,request:SignedRelayRequest,signature:string,now=Date.now(),maxAgeMs=60000){if(!/^[0-9a-f]{64}$/.test(request.payloadHash)||!/^[A-F0-9-]{8,128}$/i.test(request.nonce)||!Number.isInteger(request.timestamp)||Math.abs(now-request.timestamp)>maxAgeMs)return false;const actual=relaySignature(secret,request),a=Buffer.from(actual),b=Buffer.from(signature);return a.length===b.length&&timingSafeEqual(a,b);}
export function newRelayNonce(){return randomBytes(16).toString('hex').toUpperCase();}
