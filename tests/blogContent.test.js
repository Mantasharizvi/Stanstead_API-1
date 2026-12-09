import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBlocks, renderBlocks, types } from '../utils/blogContent.js';
test('all supported manual block types render',()=>{for(const type of types){const blocks=normalizeBlocks([{type,title:'Heading',body:'Text',items:'Label | Value',html:'<p>Raw</p>'}]);assert.ok(renderBlocks(blocks).length>0)}});
test('manual values are escaped',()=>{const html=renderBlocks(normalizeBlocks([{type:'notice',title:'<script>',body:'a & b'}]));assert.match(html,/&lt;script&gt;/);assert.match(html,/a &amp; b/);assert.ok(!html.includes('<script>'))});
test('structured input validates type and shape',()=>{assert.throws(()=>normalizeBlocks('{}'));assert.throws(()=>normalizeBlocks([{type:'unknown'}]));assert.throws(()=>normalizeBlocks([{type:'section',body:{}}]));assert.throws(()=>normalizeBlocks(Array(151).fill({type:'section'})))});
test('facts, lists and tables have semantic markup',()=>{const html=renderBlocks(normalizeBlocks([{type:'facts',items:'Effective | Date'},{type:'steps',items:'First\nSecond'},{type:'table',items:'A|B\n1|2'}]));assert.match(html,/<strong>Effective<\/strong>/);assert.match(html,/<ol><li>First<\/li>/);assert.match(html,/<th>A<\/th><th>B<\/th>/)});
