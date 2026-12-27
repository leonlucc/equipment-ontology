/** Pure geometry checks, no browser or third-party test dependencies. */
'use strict';
const assert=require('node:assert/strict');
const {routeEdges}=require('../assets/topology/routing.js');
const n=(id,x,y,width=100,height=50)=>({id,x,y,width,height});
const edge=(id,source='A',target='B')=>({id,source,target});
const close=(a,b)=>Math.abs(a-b)<1e-6;
function orthogonal(route){
  assert.equal(route.kind,'orthogonal');
  for(let i=1;i<route.points.length;i++)assert.ok(close(route.points[i-1].x,route.points[i].x)||close(route.points[i-1].y,route.points[i].y),'Every non-corner segment must be horizontal or vertical');
  const s=route.points[0],t=route.points.at(-1),dx=t.x-s.x,dy=t.y-s.y,d=Math.hypot(dx,dy);
  route.weights.forEach((w,i)=>{const distance=route.distances[i];assert.ok(close(s.x+w*dx-dy/d*distance,route.points[i+1].x));assert.ok(close(s.y+w*dy+dx/d*distance,route.points[i+1].y));});
}
for(const [x,y]of [[300,0],[0,300],[-300,0],[0,-300]])assert.equal(routeEdges([n('A',0,0),n('B',x,y)],[edge('E')]).get('E').kind,'straight');
for(const [x,y]of [[300,200],[-300,200],[300,-200],[-300,-200]])orthogonal(routeEdges([n('A',0,0),n('B',x,y)],[edge('E')]).get('E'));
for(const [x,y]of [[300,0],[0,300],[300,200]]){
  const edges=[edge('R1'),edge('R2'),edge('R3','B','A')],nodes=[n('A',0,0),n('B',x,y)];
  const original=JSON.stringify({nodes,edges}),routes=routeEdges(nodes,edges),paths=new Set();
  for(const e of edges){const route=routes.get(e.id);if(x===0||y===0){assert.equal(route.kind,'arc');assert.notEqual(route.curveDistance,0);}else orthogonal(route);const points=e.source==='A'?route.points:[...route.points].reverse();paths.add(JSON.stringify(points));assert.ok(route.sourceEndpoint&&route.targetEndpoint);if(y===0){assert.equal(points[0].x,50);assert.equal(points.at(-1).x,x-50);assert.equal(points[0].y,points.at(-1).y);assert.ok(Math.abs(points[0].y)<=15);}if(x===0){assert.equal(points[0].y,25);assert.equal(points.at(-1).y,y-25);assert.equal(points[0].x,points.at(-1).x);assert.ok(Math.abs(points[0].x)<=15);}}
  assert.equal(paths.size,3);assert.equal(JSON.stringify({nodes,edges}),original,'Routing must not rewrite facts or positions');
}
const blocked=routeEdges([n('A',0,0),n('B',300,0),n('obstacle',150,0)],[edge('E')]).get('E');orthogonal(blocked);
assert.ok(blocked.points.some(p=>Math.abs(p.y)>41),'Aligned connections must detour around intervening nodes');
assert.equal(routeEdges([n('A',0,0)],[edge('self','A','A')]).get('self').kind,'curve');
assert.equal(routeEdges([n('A',0,0),n('B',0,0)],[edge('E')]).get('E').kind,'curve');
assert.equal(routeEdges([n('A',0,0),n('B',300,200),n('block',0,0,1000,1000)],[edge('E')]).get('E').kind,'curve');
const starNodes=[n('A',0,0),n('B',-300,250),n('C',0,250),n('D',300,250)],starEdges=[edge('left','A','B'),edge('middle','A','C'),edge('right','A','D')],starRoutes=[...routeEdges(starNodes,starEdges).values()];
function overlap(a,b){let result=0;for(let i=1;i<a.length;i++)for(let j=1;j<b.length;j++){const p=a[i-1],q=a[i],r=b[j-1],s=b[j];if(close(p.x,q.x)&&close(r.x,s.x)&&close(p.x,r.x))result+=Math.max(0,Math.min(Math.max(p.y,q.y),Math.max(r.y,s.y))-Math.max(Math.min(p.y,q.y),Math.min(r.y,s.y)));if(close(p.y,q.y)&&close(r.y,s.y)&&close(p.y,r.y))result+=Math.max(0,Math.min(Math.max(p.x,q.x),Math.max(r.x,s.x))-Math.max(Math.min(p.x,q.x),Math.min(r.x,s.x)));}return result;}
for(let i=0;i<starRoutes.length;i++)for(let j=i+1;j<starRoutes.length;j++)assert.equal(overlap(starRoutes[i].points,starRoutes[j].points),0,'Independent branches must avoid shared trunk segments when alternative lanes exist');
const pair=routeEdges([n('K01',0,0,230,76),n('S01',310,0,230,76)],[edge('R011','K01','S01'),edge('R012','K01','S01')]);
for(const r of pair.values()){assert.equal(r.kind,'arc');assert.equal(r.points[0].x,115);assert.equal(r.points.at(-1).x,195);assert.ok(Math.abs(r.points[0].y)<=8);assert.equal(r.points[0].y,r.points.at(-1).y);}
assert.notEqual(pair.get('R011').sourceEndpoint,pair.get('R012').sourceEndpoint);
assert.ok(pair.get('R011').curveDistance*pair.get('R012').curveDistance<0);
const obstructedArc=routeEdges([n('A',0,0),n('B',300,0),n('obstacle',150,0,80,100)],[edge('one'),edge('two')]);
assert.ok([...obstructedArc.values()].every(r=>r.kind!=='arc'),'Blocked arcs must fall back to an alternative route');
// Same geometric order must hold for every sample, even when ID order or edge direction flips.
for(const [x,y]of [[310,0],[-310,0],[0,310],[0,-310]])for(const count of [2,3,5]){
  const nodes=[n('Valve',0,0,190,76),n('Cylinder',x,y,190,76)];
  const edges=Array.from({length:count},(_,i)=>edge('R'+i,i%2?'Valve':'Cylinder',i%2?'Cylinder':'Valve'));
  const routes=routeEdges(nodes,edges),paths=edges.map(e=>{const r=routes.get(e.id);assert.equal(r.kind,'arc');return e.source==='Valve'?r.points:[...r.points].reverse();});
  const coordinate=p=>y===0?p.y:p.x;
  for(let i=0;i<paths.length;i++)for(let j=i+1;j<paths.length;j++){
    const sign=Math.sign(coordinate(paths[i][0])-coordinate(paths[j][0]));assert.notEqual(sign,0);
    for(let k=0;k<paths[i].length;k++)assert.equal(Math.sign(coordinate(paths[i][k])-coordinate(paths[j][k])),sign,'Parallel arcs must not swap upper/lower or left/right order');
  }
}
// A node's entire perimeter must be exhausted before an attachment is reused.
const crowdedNodes=[n('Hub',0,0,20,20),n('R',300,0,20,20),n('D',0,300,20,20),n('L',-300,0,20,20),n('U',0,-300,20,20),n('X',300,300,20,20),n('Y',-300,-300,20,20)];
const crowdedEdges=crowdedNodes.slice(1).map((node,i)=>edge('busy'+i,i%2?node.id:'Hub',i%2?'Hub':node.id));
const edgeMap=new Map(crowdedEdges.map(e=>[e.id,e])),attachments=new Set();
for(const[id,r]of routeEdges(crowdedNodes,crowdedEdges)){const e=edgeMap.get(id),point=e.source==='Hub'?r.sourceEndpoint:r.targetEndpoint;assert.ok(point);if(attachments.has(point))assert.equal(attachments.size,4,'Do not reuse a port while another face still has unused ports');attachments.add(point);}
assert.equal(attachments.size,4);
const loops=routeEdges([n('Hub',0,0,20,20)],[edge('s1','Hub','Hub'),edge('s2','Hub','Hub'),edge('s3','Hub','Hub')]);
const loopPorts=new Set();for(const r of loops.values())for(const p of [r.sourceEndpoint,r.targetEndpoint]){assert.ok(p);if(loopPorts.has(p))assert.equal(loopPorts.size,4);loopPorts.add(p);}
assert.equal(loopPorts.size,4);
// Directed edges use renderer-managed endpoints; no custom port allocation or shared bus.
const directedNodes=[n('A',0,0),n('B',-300,250),n('C',0,250),n('D',300,250)];
const directedEdges=['B','C','D'].map((target,i)=>({...edge('d'+i,'A',target),directed:true}));
const native=routeEdges(directedNodes,directedEdges);
for(const r of native.values()){assert.equal(r.kind,'directed');assert.equal(r.sourceEndpoint,undefined);assert.equal(r.targetEndpoint,undefined);assert.equal(r.sharedOutlet,undefined);}
const mixed=[...directedEdges,edge('u','A','C')];
assert.deepEqual(routeEdges(directedNodes,mixed).get('u'),routeEdges(directedNodes,[edge('u','A','C')]).get('u'),'Directed edges must not reserve undirected connection points');
console.log('PASS: straight horizontal/vertical, rounded orthogonal in four quadrants, distinct parallel/reversed lanes, obstacle detours, self/overlap/congestion fallback, segment coordinate conversion, source immutability.');

// The six branches between two headers must stay in their own layer gaps.
{
  const valves=Array.from({length:6},(_,i)=>n('v'+i,(i-2.5)*240,148,190,76));
  const nodes=[n('upper',0,0,190,76),...valves,n('lower',0,296,190,76)];
  const links=valves.flatMap(v=>[edge('a'+v.id,'upper',v.id),edge('b'+v.id,v.id,'lower')]);
  const routes=routeEdges(nodes,links,148);
  for(const [id,r] of routes){
    orthogonal(r);
    const top=id.startsWith('a')?38:186;
    assert.ok(r.points.every(p=>p.y>=top&&p.y<=top+72));
  }
  assert.equal(new Set(valves.map(v=>routes.get('a'+v.id).sourceEndpoint)).size,6);
}

// Directed connections in a layered device graph share the obstacle and port router.
{
  const nodes=[n('a',0,0),n('b',0,180),n('c',0,360)];
  const links=[edge('ab','a','b'),edge('ac','a','c'),edge('bc','b','c')];
  const r=routeEdges(nodes,links.map(e=>({...e,directed:true})),180);
  orthogonal(r.get('ac'));
  assert.notEqual(r.get('ac').sourceEndpoint,r.get('ab').sourceEndpoint);
  assert.notEqual(r.get('ac').targetEndpoint,r.get('bc').targetEndpoint);
}
{
  const nodes=[n('a',0,0),n('b',250,0),n('c',500,180),n('d',750,180)];
  const r=routeEdges(nodes,[edge('ac','a','c'),edge('bd','b','d')],180);
  assert.notEqual(r.get('ac').points[1].y,r.get('bd').points[1].y);
}

// Mixed fan: a long branch, a reversed parallel pair and two adjacent branches.
// Both ends must keep the same left-to-right order regardless of input order.
function crosses(a,b){
  for(let i=1;i<a.length;i++)for(let j=1;j<b.length;j++){
    const [h,k,v,w]=close(a[i].y,a[i-1].y)?
      [a[i-1],a[i],b[j-1],b[j]]:[b[j-1],b[j],a[i-1],a[i]];
    if((h.x-v.x)*(k.x-v.x)<0&&(v.y-h.y)*(w.y-h.y)<0)return true;
  }
  return false;
}
for(const sx of [1,-1])for(const sy of [1,-1]){
  const nodes=[n('hub',0,0,190,76),...[-600,-300,0,300].map((x,i)=>n(i,x*sx,(i?180:360)*sy,190,76))];
  const links=[edge('r','hub',3),edge('c',2,'hub'),edge('a','hub',1),edge('l','hub',0),edge('b',1,'hub')].map(e=>({...e,directed:true}));
  for(const order of [links,links.slice().reverse()]){
    const routes=routeEdges(nodes,order,180);
    const paths=['l','a','b','c','r'].map(id=>{
      const r=routes.get(id);
      orthogonal(r);
      return links.find(e=>e.id===id).source==='hub'?r.points:r.points.slice().reverse();
    });
    paths.sort((a,b)=>a.at(-1).x-b.at(-1).x);
    for(let i=0;i<paths.length;i++)for(let j=i+1;j<paths.length;j++){
      const a=paths[i],b=paths[j];
      assert.ok(a[0].x<b[0].x,'Hub ports must follow the remote endpoints');
      assert.equal(crosses(a,b),false,JSON.stringify([a,b]));
      assert.equal(overlap(a,b),0);
    }
  }
}
// All leaves on the same side: longer branches need to turn earlier.
for(const sign of [-1,1]){
  const hub=n('H',0,0,190,76);
  const leaves=[4,1,3,2].map(i=>n(i,sign*i*240,180,190,76));
  const routes=routeEdges([hub,...leaves],leaves.map(v=>edge(v.id,'H',v.id)),180);
  for(let i=1;i<4;i++){
    const a=routes.get(i).points,b=routes.get(i+1).points;
    assert.ok(sign*a[0].x<sign*b[0].x);
    assert.ok(a[1].y>b[1].y);
    assert.equal(crosses(a,b),false);
  }
}
// Side ports follow top-to-bottom geometry on dragged nodes.
for(const sign of [-1,1]){
  const nodes=[n('h',0,0,190,76),...[-120,0,120].map((y,i)=>n(i,600*sign,y,190,76))];
  const r=routeEdges(nodes,[edge(2,'h',2),edge(1,1,'h'),edge(0,'h',0)],180);
  const ports=[r.get(0).points[0],r.get(1).points.at(-1),r.get(2).points[0]];
  assert.ok(ports.every(p=>p.x===95*sign));
  assert.ok(ports[0].y<ports[1].y&&ports[1].y<ports[2].y);
}

// Horizontal type fans keep ports and bends ordered, even at a fixed narrow gap.
const {routeTypes}=require('../assets/topology/routing.js');
for(const count of [6,10,16]){
  const nodes=[n('hub',0,0,230,76)],edges=[];
  for(let i=0;i<count;i++){
    nodes.push(n(i,390,(i-(count-1)/2)*194,230,76));
    edges.push(i%2?edge(i,i,'hub'):edge(i,'hub',i));
  }
  const routes=routeTypes(nodes,edges,390);
  const paths=edges.map(e=>{
    const route=routes.get(e.id);
    orthogonal(route);
    return e.source==='hub'?route.points:route.points.slice().reverse();
  });
  for(const [i,path] of paths.entries()){
    assert.equal(path[0].x,115);
    assert.equal(path.at(-1).x,275);
    if(!i)continue;
    assert.ok(path[0].y>paths[i-1][0].y);
    if(i<count/2)assert.ok(path[1].x>paths[i-1][1].x);
    if(i>count/2)assert.ok(path[1].x<paths[i-1][1].x);
  }
}
const bypass=routeTypes([n('A',0,0),n('B',780,0),n('middle',390,0,230,300)],
  [{...edge('back','B','A'),directed:true}],390).get('back');
orthogonal(bypass);
assert.ok(bypass.points.some(p=>Math.abs(p.y)>150));
