import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults,geometry,validatePreset } from '../src/model.ts';
test('resizes each image using its oriented aspect ratio',()=>{
  for(const [w,h,ow,oh] of [[3000,2000,2000,1333],[2400,3600,2000,3000],[1200,800,1200,800]]) {
    const result=geometry(w,h,defaults);
    assert.deepEqual([result.width,result.height],[ow,oh]);
  }
  assert.deepEqual(Object.values(geometry(1200,800,{...defaults,upscale:true})).slice(-2),[2000,1333]);
});
test('distinguishes center crop, fit and unlocked stretch',()=>{
  const box={...defaults,resize:'box' as const,width:1900,height:400};
  assert.deepEqual(Object.values(geometry(3000,2000,box)).slice(-2),[600,400]);
  const crop=geometry(3000,2000,{...box,crop:true});
  assert.deepEqual([crop.width,crop.height,crop.x],[1900,400,0]);
  assert.ok(crop.y>600);
  assert.deepEqual(Object.values(geometry(3000,2000,{...box,locked:false})).slice(-2),[1900,400]);
});
test('validates imported preset settings',()=>{
  assert.throws(()=>validatePreset({name:'Bad',settings:{width:-1}}));
  assert.throws(()=>validatePreset({name:'Bad',settings:{format:'unknown'}}));
  assert.throws(()=>validatePreset({name:'Bad',settings:{unknown:true}}));
  assert.deepEqual(validatePreset({name:' Example ',settings:{width:700}}),{name:'Example',settings:{...defaults,width:700}});
});
