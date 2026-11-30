import { test } from 'node:test';
import assert from 'node:assert/strict';
import { names, outputName } from '../src/export.ts';
import { defaults } from '../src/model.ts';

test('allocates unique ZIP names case insensitively and preserves decoded folder boundaries',()=>{
  const allocate=names();
  assert.equal(allocate('photos/a.webp'),'photos/a.webp');
  assert.equal(allocate('photos/A.webp'),'photos/A-2.webp');
  assert.equal(allocate('photos/a-2.webp'),'photos/a-2-2.webp');
  assert.equal(allocate('portraits/a.webp'),'portraits/a.webp');
  const ex={clean:true,folders:true,prefix:'Client A'};
  assert.equal(outputName('images/../Café Interior.PNG',defaults,ex,768),'images/client-a-cafe-interior-768w.webp');
  assert.equal(outputName('A Photograph.JPG',{...defaults,format:'original'},{...ex,clean:false,folders:false,prefix:''}),'A Photograph.JPG');
});
