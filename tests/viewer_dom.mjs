/** DOM and graph-data regression checks. A browser/canvas check is still separate.
 * Usage: node tests/viewer_dom.mjs /absolute/path/to/happy-dom/lib/index.js [generated.html]
 * happy-dom 21.0.4 is a development-only dependency, not needed to generate pages.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(!process.argv[2])throw new Error('Pass the happy-dom module path; see tests/README.md.');
const {Window}=await import(pathToFileURL(path.resolve(process.argv[2])));
const require=createRequire(import.meta.url);
const cytoscape=require(path.join(root,'assets/topology/vendor/cytoscape-3.35.1.min.js'));
const html=fs.readFileSync(process.argv[3]||path.join(root,'assets/examples/hydraulic-hoist/visualization/topology.html'),'utf8');
const window=new Window({url:'http://localhost/',width:1600,height:1000,settings:{disableJavaScriptEvaluation:true,disableCSSFileLoading:true,disableJavaScriptFileLoading:true}});
window.document.write(html);
window.happyDOM.setWindowSize({width:1600,height:1000});
const instances=[];
window.cytoscape=options=>{
  // Use the actual graph/style engine. Canvas mounting and animations require a real browser.
  const copy=x=>typeof x==='function'?x:Array.isArray(x)?Array.from(x,copy):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,copy(v)])):x;
  const cy=cytoscape({...copy({...options,container:undefined}),headless:true,styleEnabled:true});
  const proto=Object.getPrototypeOf(cy.collection());
  if(!proto.realmDataAdapter){const original=proto.data;proto.data=function(...args){if(args[0]&&typeof args[0]==='object'&&!Array.isArray(args[0]))args[0]=copy(args[0]);return original.apply(this,args);};proto.realmDataAdapter=true;}
  cy.mount=()=>cy;cy.unmount=()=>cy;cy.resize=()=>cy;cy.fit=()=>cy;cy.animate=()=>cy;
  instances.push(cy);return cy;
};
window.eval(fs.readFileSync(path.join(root,'assets/topology/routing.js'),'utf8'));
window.eval(fs.readFileSync(path.join(root,'assets/topology/aggregate.js'),'utf8'));
window.eval(fs.readFileSync(path.join(root,'assets/topology/viewer.js'),'utf8'));
const doc=window.document,$=s=>doc.querySelector(s),all=s=>[...doc.querySelectorAll(s)];
try {
  assert.equal(instances.length,1);const equipment=instances[0];
  assert.equal(equipment.nodes().length,8);assert.equal(equipment.edges().length,17);
  assert.ok(equipment.nodes().every(n=>n.width()===190));
  const assembly=equipment.nodes('.assembly')[0];
  assert.equal(assembly.data('badge'),'总成 7');
  assert.ok(assembly.hasClass('open'));
  const toggleAssembly=text=>all('#review-tools button').find(b=>b.textContent===text).click();
  toggleAssembly('收起部件');
  assert.equal(assembly.data('badge'),'总成 7');
  assert.ok(!assembly.hasClass('open'));
  toggleAssembly('展开部件');
  assert.ok(assembly.hasClass('open'));
  const composition=equipment.edges().filter(e=>e.data('record').labels[0]==='CONTAINS');
  assert.ok(composition.every(e=>e.hasClass('route-directed')));
  assert.ok(composition.every(e=>e.data('routeSourceEndpoint')==='outside-to-node'&&e.data('routeTargetEndpoint')==='outside-to-node'));
  assert.ok(composition.every(e=>e.data('record').directed));
  assert.equal(new Set(composition.map(e=>e.data('record').id)).size,7);
  const mechanical=equipment.edges().filter(e=>e.data('record').id==='R007')[0];
  assert.equal(mechanical.style('curve-style'),'straight');
  const fluidPair=equipment.edges().filter(e=>['R009','R010'].includes(e.data('record').id));
  assert.ok(fluidPair.every(e=>e.style('curve-style')==='unbundled-bezier'));
  const controlLinks=equipment.edges().filter(e=>['R011','R012'].includes(e.data('record').id));
  assert.ok(controlLinks.every(e=>e.style('curve-style')==='unbundled-bezier'));
  for(const e of controlLinks){const s=e.data('routeSourceEndpoint').split(' ').map(parseFloat),t=e.data('routeTargetEndpoint').split(' ').map(parseFloat);assert.ok(s[0]>0&&t[0]<0);assert.equal(s[1],t[1]);assert.ok(Math.abs(s[1])<=8);}
  assert.ok(controlLinks[0].data('routeCurveDistance')*controlLinks[1].data('routeCurveDistance')<0);
  assert.notEqual(controlLinks[0].data('routeSourceEndpoint'),controlLinks[1].data('routeSourceEndpoint'));
  assert.notEqual(controlLinks[0].data('routeLabelY'),controlLinks[1].data('routeLabelY'));
  const pumpNode=equipment.nodes().filter(n=>n.data('record').id==='P01')[0],originalPosition={...pumpNode.position()};
  pumpNode.position({x:originalPosition.x,y:originalPosition.y+60});
  await new Promise(resolve=>window.requestAnimationFrame(()=>window.requestAnimationFrame(resolve)));
  assert.equal(mechanical.style('curve-style'),'round-segments');
  pumpNode.position(originalPosition);
  await new Promise(resolve=>window.requestAnimationFrame(()=>window.requestAnimationFrame(resolve)));
  assert.equal(mechanical.style('curve-style'),'straight');

  assert.equal($('#total-types').textContent,'11');assert.equal($('#total-rules').textContent,'2');
  assert.ok(!doc.body.textContent.includes('加载本体模型'));assert.ok(!doc.body.textContent.includes('导出本体模型'));
  assert.equal($('#properties-title').textContent,'静态属性');
  assert.equal($('#object-properties h4').textContent,'变量绑定');
  const rows=Array.from($('#object-properties').children);
  const boundRows=rows.slice(rows.indexOf($('#object-properties h4'))+1);
  assert.equal(boundRows.length,3);
  assert.deepEqual(boundRows.map(row=>row.querySelector('.value').textContent),
    ['K01.H01.open_sp','K01.H01.open_pv','K01.H01.fault']);
  assert.ok(boundRows[0].querySelector('.key').textContent.includes('目标开度'));
  assert.equal(boundRows[0].querySelector('small').textContent,'opening_setpoint');
  assert.equal($('#object-properties .member-tag'),null);
  assert.ok($('#object-properties').textContent.includes('500 kN'));
  const pump=all('[data-kind="equipment"]').find(b=>b.textContent.includes('P01'));pump.click();
  assert.equal($('#object-name').textContent,'液压泵');assert.ok($('#object-properties').textContent.includes('16 MPa'));
  assert.ok($('#object-properties').textContent.includes('设备清册:第3页\n技术手册:第12页'));
  assert.ok(pump.classList.contains('active'));
  assert.equal($('#object-properties h4').nextElementSibling.querySelector('.value').textContent,'K01.P01.pressure');
  assert.ok($('#object-properties').textContent.includes('80 L/min'));
  all('[data-kind="equipment"]').find(b=>b.textContent.includes('C01')).click();
  assert.equal($('#object-properties h4'),null);
  assert.ok($('#object-properties').textContent.includes('4000 mm'));
  $('[data-relation="FLUID"]').click();
  assert.equal(equipment.edges().filter(e=>e.style('display')!=='none').length,5);
  const parallels=equipment.edges().filter(e=>['R009','R010'].includes(e.data('record').id));
  assert.equal(parallels.length,2);assert.deepEqual(parallels.map(e=>e.data('portA')),['A','B']);
  assert.equal($('#legend').textContent,'流体连接');
  $('#search').value='R009';$('#search').dispatchEvent(new window.Event('input'));
  assert.equal(equipment.edges('.search-match').length,1);
  assert.equal(equipment.edges('.search-match')[0].data('record').id,'R009');
  $('#search').value='';$('#search').dispatchEvent(new window.Event('input'));
  $('[data-tab="type"]').click();assert.equal(instances.length,2);
  const types=instances[1];assert.equal(types.nodes().length,11);assert.equal(types.edges().length,10);assert.ok(types.nodes().every(n=>n.width()===230));
  assert.ok(types.nodes().every(n=>n.height()===76&&decodeURIComponent(n.data('image')).includes('viewBox="0 0 230 76"')));
  assert.ok(types.edges().every(e=>e.style('curve-style')==='round-taxi'));
  all('[data-kind="type"]').find(b=>b.textContent.includes('HydraulicHoist')).click();
  for(const label of ['目标开度','实际开度','故障告警','设定开度','停止启闭','≤ 100'])
    assert.ok($('#object-properties').textContent.includes(label));
  const cylinder=all('[data-kind="type"]').find(b=>b.textContent.includes('HydraulicCylinder'));cylinder.click();
  const values = $('#object-properties');
  assert.ok(values.textContent.includes('设备名称'));
  assert.ok(values.textContent.includes('继承'));
  assert.ok(!values.textContent.includes('{'));
  const pairs = [...values.querySelectorAll('.member-values dt')].map(dt=>[dt.textContent,dt.nextElementSibling.textContent]);
  assert.ok(pairs.some(([k,v])=>k==='数据类型' && v==='string'));
  assert.ok(pairs.some(([k,v])=>k==='必填' && v==='是'));
  assert.equal($('#detail-title').textContent,'类型详情');assert.equal($('#object-name').textContent,'液压缸');
  assert.equal(types.nodes(':selected').length,1);assert.equal(types.nodes(':selected')[0].data('record').id,'HydraulicCylinder');
  assert.ok(decodeURIComponent(types.nodes(':selected')[0].data('image')).includes('<path'));
  $('[data-tab="rules"]').click();assert.equal($('#export-png').disabled,true);
  assert.equal(all('.rule-card').length,2);
  const first=all('.rule-card')[0];
  assert.ok(first.textContent.includes('part_of'));
  assert.equal(types.edges().filter(e=>e.data('record').implicit).length,8);
  const constraint=all('.rule-card')[1];
  assert.ok(constraint.textContent.includes('HOIST_MISSING_CYLINDER'));
  const raw=constraint.querySelector('details');raw.open=true;
  assert.ok(raw.querySelector('code').textContent.includes('violation("HOIST_MISSING_CYLINDER",H)'));
  $('#search').value='HOIST_MISSING_CYLINDER';$('#search').dispatchEvent(new window.Event('input'));
  assert.equal(all('.rule-card:not(.no-match)').length,1);
  $('#search').value='';$('#search').dispatchEvent(new window.Event('input'));
  $('[data-tab="equipment"]').click();assert.equal(instances.length,2);assert.equal($('#export-png').disabled,false);
  assert.equal(equipment.edges().filter(e=>e.style('display')!=='none').length,5); // per-view state preserved
  const toggle=all('[data-kind="equipment"]')[0].querySelector('.tree-root');toggle.click();
  assert.equal(all('[data-kind="equipment"]').length,1);
  all('[data-kind="equipment"]')[0].querySelector('.tree-root').click();assert.equal(all('[data-kind="equipment"]').length,8);
  $('#validation-status').click();assert.ok($('#validation-dialog').open);
  assert.ok($('#validation-content').textContent.includes('领域规则：已完成'));
  $('#close-validation').click();assert.ok(!$('#validation-dialog').open);
  window.happyDOM.setWindowSize({width:390,height:844});
  $('#show-navigation').click();assert.ok($('#navigation').classList.contains('drawer-open'));
  $('[aria-label="关闭列表"]').click();assert.ok(!$('#navigation').classList.contains('drawer-open'));
  $('#show-details').click();assert.equal($('#show-details').getAttribute('aria-expanded'),'true');
  $('[aria-label="关闭详情"]').click();assert.equal($('#show-details').getAttribute('aria-expanded'),'false');
  console.log('PASS: counts, source properties, parallel edges, filters, search, type icons/selection, rule AST/cards/source, view state, hierarchy collapse, diagnostics, mobile drawers.');
  console.log('Not covered: native browser layout, canvas rendering and PNG pixel output.');
} finally {
  instances.forEach(c=>c.destroy());await window.happyDOM.close();
}
