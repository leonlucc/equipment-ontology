const assert=require('node:assert/strict');
const {positions}=require('../assets/topology/layout.js');
const {routeEdges}=require('../assets/topology/routing.js');

const edge=(a,b,directed=true)=>({a,b,directed});
const gap=180;
function check(ids,edges){
  const graph={nodes:ids.map(id=>({id})),edges};
  const input=JSON.stringify(graph);
  const p=positions(graph,{layerGap:gap});
  assert.deepEqual(positions(graph,{layerGap:gap}),p);
  assert.equal(JSON.stringify(graph),input);
  assert.equal(p.size,ids.length);
  for(const a of ids){
    const {x,y}=p.get(a);
    assert.ok(Number.isFinite(x)&&Number.isFinite(y));
    for(const b of ids)if(a!==b&&y===p.get(b).y)assert.ok(Math.abs(x-p.get(b).x)>=190);
  }
  return p;
}
check([],[]);
{
  const p=check(['A','B','C','D','E','F','G','H'],[
    edge('A','C'),edge('B','D'),edge('C','E'),edge('D','E'),edge('A','E'),
    edge('F','G'),edge('H','H')]);
  assert.deepEqual([...'ABCDEFGH'].map(id=>p.get(id).y/gap),[0,0,1,1,2,0,1,3]);
}
{
  const p=check([1,2,3,4,5,6],[edge(1,2),edge(2,3),edge(3,4),edge(4,2),edge(4,5),edge(6,5,false)]);
  assert.deepEqual([1,2,3,4,5,6].map(id=>p.get(id).y/gap),[0,1,2,3,4,5]);
}
{
  const p=check([1,2,3,4,5,6,7],[edge(1,3),edge(1,5),edge(2,4),edge(2,6),edge(3,7),edge(6,7)]);
  for(const [a,b] of [[3,5],[4,6]])assert.equal(Math.abs(p.get(a).x-p.get(b).x),240);
}
{
  const p=check([1,2,3,4,5],[edge(1,2),edge(1,3),edge(1,4),edge(1,5),edge(2,4,false),edge(3,5,false)]);
  assert.equal(Math.abs(p.get(2).x-p.get(4).x),240);
  assert.equal(Math.abs(p.get(3).x-p.get(5).x),240);
}
for(const size of [20,50,100,200]){
  // Five layers of partially shared branches. Alternate input order by layer.
  const width=size/5, ids=[], edges=[];
  for(let i=0;i<5;i++){
    const row=Array.from({length:width},(_,j)=>i*width+j);
    ids.push(...(i%2?row.reverse():row));
    if(i===4)continue;
    for(const a of row){
      edges.push(edge(a,a+width));
      if(a%width!==width-1)edges.push(edge(a,a+width+1));
    }
  }
  const p=check(ids,edges);
  for(const id of ids)assert.equal(p.get(id).y,Math.floor(id/width)*gap);
  function crossings(x){
    let count=0;
    for(const e of edges)for(const f of edges){
      if(Math.floor(e.a/width)===Math.floor(f.a/width)&&x(e.a)<x(f.a)&&x(e.b)>x(f.b))count++;
    }
    return count;
  }
  const before=crossings(id=>ids.indexOf(id)),after=crossings(id=>p.get(id).x);
  console.log(size,'nodes, adjacent-layer inversions',before,'->',after);
  assert.ok(after<=before/2);
  const routes=routeEdges(ids.map(id=>({id,...p.get(id),width:190,height:76})),
    edges.map(({a,b},id)=>({id,source:a,target:b,directed:true})),gap);
  assert.equal(routes.size,edges.length);
  for(const r of routes.values())assert.ok(['orthogonal','straight'].includes(r.kind));
}

// Leaf measurements occupy side columns. Multi-purpose sensors stay in the graph.
{
  const nodes=Array.from({length:14},(_,id)=>({id}));
  const edges=nodes.slice(1,13).map(n=>({...edge(n.id,0),labels:['DETECTION']}));
  edges.push(edge(12,13,false));
  const p=positions({nodes,edges},{nodeHeight:106});
  assert.equal(p.size,nodes.length);
  assert.equal(p.get(12).host,undefined);
  for(let i=1;i<12;i++)assert.equal(p.get(i).host,0);
  for(const [a,u] of p)for(const [b,v] of p)if(a!==b)
    assert.ok(Math.abs(u.x-v.x)>=190||Math.abs(u.y-v.y)>=106);
  const filtered=positions({nodes:nodes.slice(0,12),edges:edges.slice(0,11)});
  assert.equal(filtered.size,12);
  assert.equal(filtered.get(1).host,0);
}
{
  const nodes=['power','control','starter','motor','pump','assembly','valve'].map(id=>({id}));
  const edges=[edge('power','starter',false),edge('starter','motor',false),
    edge('control','pump',false),{...edge('motor','pump',false),labels:['MECHANICAL']},
    edge('pump','assembly',false),{...edge('assembly','valve'),labels:['CONTAINS']},
    edge('control','valve',false)];
  const p=positions({nodes,edges},{priority:n=>['power','control'].includes(n.id)?2:0,
    isMotor:n=>n.id==='motor',isPump:n=>n.id==='pump',layerGap:180});
  assert.deepEqual(nodes.map(n=>p.get(n.id).y/180),[0,0,1,2,3,4,5]);
}

const {typeTopology}=require('../assets/topology/layout.js');
function typeFan(count){
  const leaves=Array.from({length:count},(_,i)=>({id:'leaf'+i}));
  return typeTopology({nodes:[{id:'Controller'},...leaves],
    edges:leaves.map(n=>edge('Controller',n.id))},76);
}
const denseFan=typeFan(16);
assert.ok(denseFan.layerGap>typeFan(3).layerGap);
assert.equal(denseFan.positions.get('leaf0').x,denseFan.layerGap);
