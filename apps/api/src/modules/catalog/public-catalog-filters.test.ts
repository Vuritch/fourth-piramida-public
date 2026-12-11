import test from "node:test";
import assert from "node:assert/strict";
import { publicBrowseSchema } from "./public-catalog-browse.js";
test("catalog rejects invalid Intl language tags and inverted price ranges",()=>{
  for(const locale of ["xxxx","abc-abc","en_XX",""]) assert.equal(publicBrowseSchema.safeParse({locale,sort:"NAME_ASC"}).success,false);
  assert.equal(publicBrowseSchema.parse({locale:"EN-us"}).locale,"en-US");
  assert.equal(publicBrowseSchema.safeParse({min:100,max:20}).success,false);
  assert.equal(publicBrowseSchema.safeParse({min:20,max:100}).success,true);
});
