const assert=require('node:assert/strict');
const {groups,project}=require('../assets/topology/aggregate.js');
function graph(pairs){
  const edges=pairs.split(' ').map(([a,b],i)=>({a,b,id:'e'+i,labels:['FLUID'],directed:false}));
  const nodes=[...new Set(edges.flatMap(e=>[e.a,e.b]))].map(id=>({id,labels:['Equipment',/[xyz]/.test(id)?'Pipe':'Valve']}));
  return {nodes,edges};
}
const chain=graph('xa ab bc cy');
const before=JSON.stringify(chain);
const view=project(chain,'串联',new Set(),t=>t);
assert.equal(view.nodes.length,3);
assert.equal(view.edges.length,2);
assert.deepEqual(view.nodes.at(-1).members.map(m=>m.id),['a','b','c']);
assert.equal(view.nodes.at(-1).links.length,4);
assert.deepEqual(project(chain,'串联',new Set([view.nodes.at(-1).key]),t=>t),chain);
assert.equal(JSON.stringify(chain),before);
assert.deepEqual(groups(graph('ab bc ca'),'串联'),[]);
assert.deepEqual(groups(graph('xa ab bx'),'串联'),[]);
assert.deepEqual(groups(graph('ab bc bd'),'串联'),[]);
assert.deepEqual(groups(graph('xa ab by'),'串联'),[['a','b']]);
const parallel=graph('xa ay xb by xc yc');
assert.deepEqual(groups(parallel,'并联'),[['a','b','c']]);
assert.equal(project(parallel,'并联',new Set(),t=>t).edges.length,2);
assert.deepEqual(groups(graph('xa xb'),'并联'),[]);
assert.deepEqual(groups(graph('xa ax xb bx'),'并联'),[]);
parallel.edges[0].directed=true;
assert.deepEqual(groups(parallel,'并联'),[['b','c']]);
const composition = {a:'root',b:'a',id:'contains',labels:['CONTAINS'],directed:true};
chain.nodes.push({id:'root',labels:['Equipment','Assembly']});
chain.edges.push(composition);
assert.deepEqual(groups(chain,'串联'),[['a','b','c']]);
const combined = project(chain,'串联',new Set(),t=>t);
assert.deepEqual(combined.edges.find(edge=>edge.labels[0]==='CONTAINS').links,[composition]);
composition.labels = ['ELECTRICAL'];
assert.deepEqual(groups(chain,'串联'),[['b','c']]);
// All candidates come from the original graph. The two groups can share an endpoint.
const mixed = graph('xa ay xb by yc cd dz');
const mixedBefore = JSON.stringify(mixed);
const modes = new Set(['并联','串联']);
const projected = project(mixed,modes,new Set(),t=>t);
const groupsInView = projected.nodes.filter(node=>node.members);
assert.deepEqual(groupsInView.map(node=>[node.kind,node.members.map(member=>member.id)]),[
  ['并联',['a','b']],['串联',['c','d']]
]);
assert.deepEqual(projected.nodes.filter(node=>!node.members).map(node=>node.id),['x','y','z']);
assert.equal(projected.edges.length,4);
assert.equal(projected.edges.filter(edge=>edge.a==='y'||edge.b==='y').length,2);
const unpacked = project(mixed,modes,new Set([groupsInView[0].key]),t=>t);
assert.deepEqual(unpacked.nodes.filter(node=>node.members).map(node=>node.kind),['串联']);
assert.equal(JSON.stringify(mixed),mixedBefore);
console.log('PASS: series, parallel, exclusions, expansion and original records');
