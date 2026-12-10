import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeFeedbackPageUrl, validateFeedbackPageUrl } from "../lib/feedback";
import { storedIntent } from "../lib/abuse/stored-intent";

test("MyRealHub page URLs normalize the exact HTTPS host and preserve page details",()=>{
 for(const [input,expected] of [
  ["https://myrealhub.ca","https://myrealhub.ca/"],
  [" HTTPS://WWW.MYREALHUB.CA/settings?section=account#photo ","https://myrealhub.ca/settings?section=account#photo"],
  ["https://myrealhub.ca?section=home","https://myrealhub.ca/?section=home"],
  ["https://myrealhub.ca#feedback","https://myrealhub.ca/#feedback"],
 ]){
  assert.equal(validateFeedbackPageUrl(input),true,input);
  assert.equal(normalizeFeedbackPageUrl(input),expected,input);
 }
 for(const value of [null,undefined,"","   "])assert.equal(normalizeFeedbackPageUrl(value),null);
});
test("lookalikes, credentials, alternate protocols, ports and control characters cannot become admin links",()=>{
 for(const value of ["https://outside.test","https://myrealhub.ca.outside.test",
  "https://outside.test/myrealhub.ca","https://myrealhub.ca@outside.test",
  "https://user:password@myrealhub.ca","https://myrealhub.ca:443/search",
  "https://myrealhub.ca./search","https://myrealhub%2eca/search",
  "https://myrealhub.ca\\@outside.test","http://myrealhub.ca/search",
  "//myrealhub.ca/search","/settings","javascript:alert(1)","https://myrealhub.ca/search\n",
  "https://myrealhub.ca/a b","https://myrealhub.ca/"+"x".repeat(2048)]){
  assert.equal(validateFeedbackPageUrl(value),false,value);
  assert.equal(normalizeFeedbackPageUrl(value),null,value);
 }
});
test("a retry in one tab reuses its ID while independent tabs can start separate submissions",()=>{
 const memory=()=>{const values=new Map<string,string>();return {
  getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value);},
 };};
 const firstTab=memory(),secondTab=memory(),fingerprint="a".repeat(64),key="feedback-fixture";
 const first=storedIntent(firstTab,key,fingerprint);first.finish("saved");
 const retry=storedIntent(firstTab,key,fingerprint),freshTab=storedIntent(secondTab,key,fingerprint);
 assert.equal(retry.operationId,first.operationId);
 assert.notEqual(freshTab.operationId,first.operationId);
});
