/* Geometry-only routing. Positions and attachment points never change model endpoints. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.EquipmentRouting=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const EPS=1e-6,CLEARANCE=16,STUB=26;
  const same=(a,b)=>Math.abs(a-b)<EPS;
  const equal=(a,b)=>same(a.x,b.x)&&same(a.y,b.y);
  const normals={left:{x:-1,y:0},right:{x:1,y:0},top:{x:0,y:-1},bottom:{x:0,y:1}};
  function simplify(points){
    const out=[];
    for(const p of points){
      if(out.length&&equal(out.at(-1),p))continue;
      while(out.length>1){const a=out.at(-2),b=out.at(-1);if(!((same(a.x,b.x)&&same(b.x,p.x))||(same(a.y,b.y)&&same(b.y,p.y))))break;if((b.x-a.x)*(p.x-b.x)+(b.y-a.y)*(p.y-b.y)<0)break;out.pop();}
      out.push({x:p.x,y:p.y});
    }
    return out;
  }
  const box=n=>({id:n.id,left:n.x-n.width/2-CLEARANCE,right:n.x+n.width/2+CLEARANCE,top:n.y-n.height/2-CLEARANCE,bottom:n.y+n.height/2+CLEARANCE});
  function intersects(a,b,r){
    if(same(a.x,b.x))return a.x>r.left&&a.x<r.right&&Math.max(a.y,b.y)>r.top&&Math.min(a.y,b.y)<r.bottom;
    if(same(a.y,b.y))return a.y>r.top&&a.y<r.bottom&&Math.max(a.x,b.x)>r.left&&Math.min(a.x,b.x)<r.right;
    return true;
  }
  function curvePoints(start,end,distance){
    const dx=end.x-start.x,dy=end.y-start.y,d=Math.hypot(dx,dy),control={x:(start.x+end.x)/2-dy/d*distance,y:(start.y+end.y)/2+dx/d*distance};
    const points=[];for(let i=0;i<=32;i++){const t=i/32,u=1-t;points.push({x:u*u*start.x+2*u*t*control.x+t*t*end.x,y:u*u*start.y+2*u*t*control.y+t*t*end.y});}return points;
  }
  function curveClear(points,boxes,source,target){
    for(let i=1;i<points.length;i++)for(const r of boxes){
      if(r.id===source||r.id===target)continue;
      // A chord's small bounding rectangle conservatively covers this sampled arc segment.
      const a=points[i-1],b=points[i];if(Math.max(a.x,b.x)>r.left&&Math.min(a.x,b.x)<r.right&&Math.max(a.y,b.y)>r.top&&Math.min(a.y,b.y)<r.bottom)return false;
    }return true;
  }
  function clear(points,boxes,source,target){
    for(let i=0;i<points.length-1;i++)for(const r of boxes){if((i===0&&r.id===source)||(i===points.length-2&&r.id===target))continue;if(intersects(points[i],points[i+1],r))return false;}
    return true;
  }
  function length(points){let n=0;for(let i=1;i<points.length;i++)n+=Math.abs(points[i].x-points[i-1].x)+Math.abs(points[i].y-points[i-1].y);return n;}
  function segments(points){
    const s=points[0],t=points.at(-1),dx=t.x-s.x,dy=t.y-s.y,d2=dx*dx+dy*dy,d=Math.sqrt(d2),weights=[],distances=[];
    for(const p of points.slice(1,-1)){weights.push(((p.x-s.x)*dx+(p.y-s.y)*dy)/d2);distances.push((-(p.x-s.x)*dy+(p.y-s.y)*dx)/d);}
    return {weights,distances};
  }
  function facePair(s,t){
    if(same(s.y,t.y)||(!same(s.x,t.x)&&Math.abs(t.x-s.x)/(s.width+t.width)>=Math.abs(t.y-s.y)/(s.height+t.height)))return t.x>s.x?['right','left']:['left','right'];
    return t.y>s.y?['bottom','top']:['top','bottom'];
  }
  const faceLimit=(n,face)=>Math.max(0,(face==='left'||face==='right'?n.height:n.width)/2-10);
  function attachment(n,face,offset){const v=normals[face];return {x:n.x+v.x*n.width/2+(v.y?offset:0),y:n.y+v.y*n.height/2+(v.x?offset:0)};}
  function endpoint(n,p){return `${Number((p.x-n.x).toFixed(6))}px ${Number((p.y-n.y).toFixed(6))}px`;}
  function outward(points,sourceFace,targetFace){
    const s=points[0],a=points[1],t=points.at(-1),b=points.at(-2),sn=normals[sourceFace],tn=normals[targetFace];
    return (a.x-s.x)*sn.x+(a.y-s.y)*sn.y>EPS&&(b.x-t.x)*tn.x+(b.y-t.y)*tn.y>EPS;
  }
  // Exact shared segments are expensive; nearby parallel segments and crossings are softer costs.
  function congestion(points,occupied){
    let cost=0;
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],horizontal=same(a.y,b.y);
      for(const [c,d]of occupied){
        const otherHorizontal=same(c.y,d.y);
        if(!otherHorizontal&&!same(c.x,d.x))continue;
        if(horizontal===otherHorizontal){
          const gap=horizontal?Math.abs(a.y-c.y):Math.abs(a.x-c.x);
          if(gap>=10)continue;
          const overlap=horizontal?Math.min(Math.max(a.x,b.x),Math.max(c.x,d.x))-Math.max(Math.min(a.x,b.x),Math.min(c.x,d.x)):Math.min(Math.max(a.y,b.y),Math.max(c.y,d.y))-Math.max(Math.min(a.y,b.y),Math.min(c.y,d.y));
          if(overlap>EPS)cost+=overlap*(gap<EPS?10000:60*(10-gap)/10);
        }else{
          const h=horizontal?[a,b]:[c,d],v=horizontal?[c,d]:[a,b];
          if(v[0].x>Math.min(h[0].x,h[1].x)+EPS&&v[0].x<Math.max(h[0].x,h[1].x)-EPS&&h[0].y>Math.min(v[0].y,v[1].y)+EPS&&h[0].y<Math.max(v[0].y,v[1].y)-EPS)cost+=120;
        }
      }
    }
    return cost;
  }
  function routeEdges(nodes,edges,layerGap=0){
    const map=new Map(nodes.map(n=>[n.id,n])),boxes=nodes.map(box),pairs=new Map(),routes=new Map(),occupied=[],slots=new Map();
    for(const e of edges){
      if(e.directed){const s=map.get(e.source),t=map.get(e.target);routes.set(e.id,{kind:'directed',points:[],directedStyle:e.source===e.target?'bezier':s&&t&&(same(s.x,t.x)||same(s.y,t.y))?'straight':'round-taxi'});continue;}
      const key=JSON.stringify([e.source,e.target].sort());if(!pairs.has(key))pairs.set(key,[]);pairs.get(key).push(e);}
    const groups=[...pairs.values()];
    // Fan adjacent layers through the gap between them. Order attachment
    // points by the opposite endpoint and nest long runs nearest the hub.
    const fans=new Map();
    function fan(node,other){
      const key=JSON.stringify([node.id,Math.sign(other.y-node.y)]);
      if(!fans.has(key))fans.set(key,[]);
      return fans.get(key);
    }
    if(layerGap)for(const group of groups){
      const e=group[0],s=map.get(e.source),t=map.get(e.target);
      if(group.length===1&&s&&t&&same(Math.abs(s.y-t.y),layerGap)){
        fan(s,t).push(t);fan(t,s).push(s);
      }
    }
    for(const list of fans.values())list.sort((a,b)=>a.x-b.x);
    function fanRoute(s,t){
      const sf=t.y>s.y?'bottom':'top',tf=t.y>s.y?'top':'bottom';
      function offset(n,o){
        const list=fan(n,o);
        return (list.indexOf(o)-(list.length-1)/2)*Math.min(20,2*faceLimit(n,'top')/Math.max(1,list.length-1));
      }
      const a=attachment(s,sf,offset(s,t)),b=attachment(t,tf,offset(t,s));
      const hub=fan(s,t).length>=fan(t,s).length?s:t, leaf=hub===s?t:s;
      const list=fan(hub,leaf);
      const depth=Math.abs(list.indexOf(leaf)-(list.length-1)/2);
      const y=(a.y+b.y)/2+Math.sign(hub.y-leaf.y)*(depth-(list.length-1)/4)*Math.min(13,80/list.length);
      const points=simplify([a,{x:a.x,y},{x:b.x,y},b]);
      if(!clear(points,boxes,s.id,t.id))return null;
      return {kind:points.length===2?'straight':'orthogonal',points,
        ...(points.length>2?segments(points):{}),sourceEndpoint:endpoint(s,a),targetEndpoint:endpoint(t,b)};
    }
    // Reserve central facing attachments for short aligned connections before longer detours.
    const priority=group=>{const s=map.get(group[0].source),t=map.get(group[0].target);if(!s||!t)return Infinity;return (same(s.x,t.x)||same(s.y,t.y)?0:1e9)+Math.abs(t.x-s.x)+Math.abs(t.y-s.y);};
    groups.sort((a,b)=>priority(a)-priority(b));
    function ports(node){
      if(!slots.has(node.id)){
        const list=[];for(const face of Object.keys(normals)){const limit=faceLimit(node,face);list.push({face,offset:0,uses:0});for(let p=6;p<=limit;p+=6)list.push({face,offset:-p,uses:0},{face,offset:p,uses:0});}slots.set(node.id,list);
      }return slots.get(node.id);
    }
    function reserve(s,sf,t,tf,desired,aligned,multiple){
      const sl=ports(s),tl=ports(t),free=list=>list.filter(p=>p.uses===0);
      const spacing=(port,list)=>multiple?0:list.some(p=>p.uses&&p.face===port.face&&Math.abs(p.offset-port.offset)<10)?30:0;
      // For facing aligned nodes, reserve matching unused offsets on both ends first.
      if(aligned&&s.id!==t.id){
        const matches=free(sl).filter(p=>p.face===sf).map(p=>({a:p,b:free(tl).find(q=>q.face===tf&&q.offset===p.offset)})).filter(pair=>pair.b);
        matches.sort((x,y)=>Math.abs(x.a.offset-desired)+spacing(x.a,sl)+spacing(x.b,tl)-Math.abs(y.a.offset-desired)-spacing(y.a,sl)-spacing(y.b,tl));
        if(matches.length){const {a,b}=matches[0];a.uses++;b.uses++;return [a,b];}
      }
      function pick(list,face){
        const unused=free(list),candidates=unused.length?unused:[...list];
        const faceCost=p=>p.face===face?0:(normals[p.face].x*normals[face].x+normals[p.face].y*normals[face].y<0?20000:10000);
        candidates.sort((a,b)=>(unused.length?0:a.uses-b.uses)*1e6+faceCost(a)-faceCost(b)+Math.abs(a.offset-desired)-Math.abs(b.offset-desired)+spacing(a,list)-spacing(b,list));
        const chosen=candidates[0];chosen.uses++;return chosen;
      }
      const a=pick(sl,sf),b=pick(tl,tf);return [a,b];
    }
    function commit(id,route){routes.set(id,route);for(let i=1;i<route.points.length;i++)occupied.push([route.points[i-1],route.points[i]]);}
    for(const group of groups){
      for(let index=0;index<group.length;index++){
        const e=group[index],s=map.get(e.source),t=map.get(e.target),curve={kind:'curve',points:[],curveDistance:(index%2?-1:1)*(66+24*Math.floor(index/2))*(e.source<e.target?1:-1),loopDirection:30+index*35};
        if(!s||!t){routes.set(e.id,curve);continue;}
        if(layerGap&&group.length===1&&same(Math.abs(s.y-t.y),layerGap)){
          const route=fanRoute(s,t);
          if(route){commit(e.id,route);continue;}
        }
        const aligned=same(s.x,t.x)||same(s.y,t.y),[preferredSource,preferredTarget]=facePair(s,t),limit=Math.min(faceLimit(s,preferredSource),faceLimit(t,preferredTarget)),pitch=group.length>1?Math.min(12,2*limit/(group.length-1)):12;
        const desired=(index-(group.length-1)/2)*pitch,[sp,tp]=reserve(s,preferredSource,t,preferredTarget,desired,aligned,group.length>1);
        const sf=sp.face,tf=tp.face,so=sp.offset,to=tp.offset,start=attachment(s,sf,so),end=attachment(t,tf,to);
        const meta={sourceEndpoint:endpoint(s,start),targetEndpoint:endpoint(t,end),sourceFace:sf,targetFace:tf,
          labelX:aligned&&same(s.x,t.x)&&group.length>1?(so<0?-32:32):0,
          labelY:aligned&&same(s.y,t.y)&&group.length>1?(so<0?-12:12):-8,
          portX:aligned&&same(s.x,t.x)&&group.length>1?(so<0?-14:14):0,
          portY:aligned&&same(s.y,t.y)&&group.length>1?(so<0?-12:12):13};
        Object.assign(curve,meta);
        if(e.source===e.target||equal(s,t)){routes.set(e.id,curve);continue;}
        const direct=[start,end];
        if(aligned&&group.length>1&&sf===preferredSource&&tf===preferredTarget&&same(so,to)&&outward(direct,sf,tf)){
          // Match curvature to the actual attachment order in world coordinates, not ID order.
          // The perpendicular vector flips when the endpoints are reversed.
          const orientation=same(s.y,t.y)?Math.sign(end.x-start.x):-Math.sign(end.y-start.y);
          const base=Math.min(48,Math.max(22,Math.hypot(end.x-start.x,end.y-start.y)*.22));
          const bend=so===0?base*.5:Math.sign(so)*(base+Math.abs(so)*.8);
          const distance=bend*orientation;
          const points=curvePoints(start,end,distance);
          if(curveClear(points,boxes,s.id,t.id)){commit(e.id,{kind:'arc',points,curveDistance:distance,...meta});continue;}
        }

        if(aligned&&(same(start.x,end.x)||same(start.y,end.y))&&outward(direct,sf,tf)&&clear(direct,boxes,s.id,t.id)&&congestion(direct,occupied)<1000){commit(e.id,{kind:'straight',points:direct,...meta});continue;}
        const sn=normals[sf],tn=normals[tf],a={x:start.x+sn.x*STUB,y:start.y+sn.y*STUB},b={x:end.x+tn.x*STUB,y:end.y+tn.y*STUB};
        const lane=(index-(group.length-1)/2)*28;
        const xs=[(a.x+b.x)/2+lane,Math.min(s.x-s.width/2,t.x-t.width/2)-40-index*24,Math.max(s.x+s.width/2,t.x+t.width/2)+40+index*24];
        const ys=[(a.y+b.y)/2+lane,Math.min(s.y-s.height/2,t.y-t.height/2)-40-index*24,Math.max(s.y+s.height/2,t.y+t.height/2)+40+index*24];
        const nearby=boxes.filter(r=>r.id!==s.id&&r.id!==t.id).sort((x,y)=>Math.abs((x.left+x.right)/2-(s.x+t.x)/2)+Math.abs((x.top+x.bottom)/2-(s.y+t.y)/2)-Math.abs((y.left+y.right)/2-(s.x+t.x)/2)-Math.abs((y.top+y.bottom)/2-(s.y+t.y)/2)).slice(0,3);
        for(const r of nearby){xs.push(r.left-12,r.right+12);ys.push(r.top-12,r.bottom+12);}
        // Already occupied channels also offer shifted alternatives instead of reusing a long trunk.
        for(const [c,d]of occupied.slice(-16)){if(same(c.x,d.x))xs.push(c.x-16,c.x+16);else ys.push(c.y-16,c.y+16);}
        const candidates=[];
        for(const x of new Set(xs))candidates.push([start,a,{x,y:a.y},{x,y:b.y},b,end]);
        for(const y of new Set(ys))candidates.push([start,a,{x:a.x,y},{x:b.x,y},b,end]);
        for(const x of xs.slice(1,3))for(const y of ys.slice(1,3)){candidates.push([start,a,{x,y:a.y},{x,y},{x:b.x,y},b,end]);candidates.push([start,a,{x:a.x,y},{x,y},{x,y:b.y},b,end]);}
        const viable=[];
        for(const candidate of candidates){const points=simplify(candidate);if(points.length<3||!outward(points,sf,tf)||!clear(points,boxes,s.id,t.id))continue;viable.push({points,score:length(points)+(points.length-2)*20+congestion(points,occupied)});}
        viable.sort((x,y)=>x.score-y.score);
        if(!viable.length){routes.set(e.id,curve);continue;}
        const points=viable[0].points;commit(e.id,{kind:'orthogonal',points,...segments(points),...meta});
      }
    }
    return routes;
  }
  return {routeEdges};
});
