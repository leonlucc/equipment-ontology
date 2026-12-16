// Visual projection only. Never change the source records or infer port continuity.
(function(root){
  'use strict';
  function groups(graph,kind){
    const adjacent=new Map(graph.nodes.map(n=>[n.id,[]]));
    const signature=new Map();
    for(const n of graph.nodes){
      const types=n.labels.filter(t=>t!=='Equipment').sort();
      if(types.length)signature.set(n.id,JSON.stringify(types));
    }
    for(const e of graph.edges){
      if(e.labels[0]==='CONTAINS')continue;
      for(const [id,to,dir] of [[e.a,e.b,1],[e.b,e.a,-1]]){
        adjacent.get(id).push({to,dir:e.directed?dir:0,rel:e.labels[0]});
      }
    }
    const eligible=new Map();
    for(const [id,links] of adjacent){
      if(!signature.has(id)||!links.length||links.length>2)continue;
      const rel=links[0].rel;
      if(links.some(l=>l.rel!==rel||l.to===id))continue;
      if(links.length===2&&links[0].to===links[1].to)continue;
      eligible.set(id,links);
    }
    const found=[],used=new Set();
    if(kind==='并联'){
      const buckets=new Map();
      for(const [id,links] of eligible){
        if(links.length!==2)continue;
        const ends=links.map(l=>[l.to,l.dir]).sort((a,b)=>a[0]<b[0]?-1:1);
        const key=JSON.stringify([signature.get(id),links[0].rel,ends]);
        if(!buckets.has(key))buckets.set(key,[]);
        buckets.get(key).push(id);
      }
      for(const ids of buckets.values())if(ids.length>1)found.push(ids);
    }else if(kind==='串联'){
      const next=new Map();
      for(const [id,links] of eligible){
        if(links.length===2&&links[0].dir+links[1].dir!==0)continue;
        next.set(id,links.map(l=>l.to).filter(to=>signature.get(to)===signature.get(id)));
      }
      // Start at chain ends. Closed rings and forks cannot form a series group.
      for(const [id,links] of next){
        if(used.has(id)||links.filter(k=>next.has(k)).length!==1)continue;
        const ids=[];
        let current=id;
        while(current!==undefined){
          ids.push(current);used.add(current);
          current=next.get(current).find(k=>next.has(k)&&!used.has(k));
        }
        const outside=ids.flatMap(k=>eligible.get(k).map(l=>l.to)).filter(k=>!ids.includes(k));
        if(ids.length>1&&new Set(outside).size===outside.length)found.push(ids);
      }
    }
    return found;
  }

  function project(graph,kinds,expanded,typeName){
    const records=new Map(graph.nodes.map(n=>[n.id,n])),owner=new Map(),nodes=[],edges=[];
    // Detect both patterns on the same graph and give each device a single owner.
    const membership = new Map();
    const candidates = [];
    for (const kind of typeof kinds === 'string' ? [kinds] : kinds) {
      for (const ids of groups(graph, kind)) {
        const key = JSON.stringify(['group', kind, ids]);
        candidates.push({kind, ids, key});
        for (const id of ids) membership.set(id, (membership.get(id) || 0) + 1);
      }
    }
    for (const {kind, ids, key} of candidates) {
      if (expanded.has(key) || ids.some(id => membership.get(id) > 1)) continue;
      let id=key;
      while(records.has(id))id+='~';
      const members=ids.map(k=>records.get(k)),labels=members[0].labels;
      const title=labels.filter(t=>t!=='Equipment').map(typeName).join(' / ');
      const group={key,id,labels,kind,members,links:[],properties:[{key:'name',values:[{value:title}]}]};
      nodes.push(group);
      for(const k of ids)owner.set(k,group);
    }
    const bundles=new Map();
    for(const e of graph.edges){
      const left=owner.get(e.a),right=owner.get(e.b);
      if(!left&&!right){edges.push(e);continue;}
      if(left)left.links.push(e);
      if(right&&right!==left)right.links.push(e);
      if(left===right)continue;
      const a=left?.id??e.a,b=right?.id??e.b;
      const key=JSON.stringify(['bundle',e.labels[0],e.directed,e.directed?[a,b]:[a,b].sort()]);
      if(!bundles.has(key)){
        const bundle={key,id:'聚合连线',labels:e.labels,directed:e.directed,a,b,properties:[],links:[]};
        edges.push(bundle);bundles.set(key,bundle);
      }
      bundles.get(key).links.push(e);
    }
    return {nodes:graph.nodes.filter(n=>!owner.has(n.id)).concat(nodes),edges};
  }
  const api={groups,project};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.EquipmentAggregation=api;
})(globalThis);
