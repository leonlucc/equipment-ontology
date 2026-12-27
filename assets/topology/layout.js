// Work on temporary vertices only. Model edges, directions and IDs stay intact.
(function(root){
  'use strict';
  function components(vertices, neighbors){
    const seen=new Set(), groups=[];
    for(const v of vertices){
      if(seen.has(v))continue;
      const group=[v];
      seen.add(v);
      for(const u of group)for(const w of neighbors(u)){
        if(!seen.has(w)){seen.add(w);group.push(w);}
      }
      groups.push(group);
    }
    return groups;
  }

  // Iterative Kosaraju pass. Rank the condensation DAG by longest path.
  function rank(group, priority, preferSources){
    // In a supply network, composition is a local constraint. A contained
    // device cannot pull the entire assembly up to its electrical neighbour.
    const sources=group.filter(v=>priority(v)>=2&&!v.in.length);
    if(sources.length&&(preferSources||group.every(v=>v.assemblyOnly))){
      const queue=sources.slice();
      for(const v of queue)v.level=0;
      for(const v of queue)for(const w of v.links.keys()){
        if(w.level!==undefined||w.in.some(parent=>parent!==v))continue;
        if(w.drives.size&&!w.drives.has(v))continue;
        w.level=v.level+1;
        queue.push(w);
      }
      if(queue.length===group.length)return;
      for(const v of group)delete v.level;
    }
    const seen=new Set(), finish=[];
    for(const v of group){
      if(seen.has(v))continue;
      const stack=[v];
      while(stack.length){
        const u=stack.pop();
        if(u.done){finish.push(u.done);continue;}
        if(seen.has(u))continue;
        seen.add(u);
        stack.push({done:u},...u.out);
      }
    }
    const blocks=components(finish.reverse(),v=>v.in).map(members=>{
      const block={members,next:new Set(),degree:0,level:0};
      for(const v of members)v.block=block;
      return block;
    });
    for(const b of blocks)for(const v of b.members)for(const w of v.out){
      if(w.block!==b&&!b.next.has(w.block)){b.next.add(w.block);w.block.degree++;}
    }
    const queue=blocks.filter(b=>!b.degree);
    for(const b of queue){
      // Within a loop, start at its entry and keep feedback edges visible.
      const local=b.members.filter(v=>v.in.some(w=>w.block!==b));
      if(!local.length)local.push(b.members[0]);
      for(const v of local)v.level=b.level;
      let bottom=b.level;
      for(const v of local)for(const w of v.out){
        if(w.block!==b||w.level!==undefined)continue;
        w.level=v.level+1;
        bottom=Math.max(bottom,w.level);
        local.push(w);
      }
      for(const next of b.next){
        next.level=Math.max(next.level,bottom+1);
        if(!--next.degree)queue.push(next);
      }
    }
    // Undirected-only vertices grow outwards from the nearest ranked equipment.
    let anchors=group.filter(v=>v.in.length||v.out.length);
    if(!anchors.length){
      const best=Math.max(...group.map(priority));
      anchors=group.filter(v=>priority(v)===best);
      if(!best||anchors.length===group.length)anchors=[anchors[0]];
    }
    const placed=new Set(anchors);
    for(const v of anchors)for(const w of v.links.keys()){
      if(!placed.has(w)){placed.add(w);w.level=v.level+1;anchors.push(w);}
    }
  }

  function mean(links, value, fallback){
    let weight=0,sum=0;
    for(const [w,n] of links){weight+=n;sum+=n*value(w);}
    return weight?sum/weight:fallback;
  }

  // Count inversions between adjacent layers, excluding shared endpoints.
  function crossings(rows){
    let total=0;
    for(let i=1;i<rows.length;i++){
      const tree=new Int32Array(rows[i-1].length+1);
      let count=0;
      for(const v of rows[i]){
        for(const [w] of v.up){
          total+=count;
          for(let j=w.order+1;j;j-=j&-j)total-=tree[j];
        }
        for(const [w] of v.up){
          count++;
          for(let j=w.order+1;j<tree.length;j+=j&-j)tree[j]++;
        }
      }
    }
    return total;
  }

  // Pool adjacent violations to align branches while enforcing minimum clearance.
  function align(row, side){
    const pools=[];
    let offset=0;
    for(const [i,v] of row.entries()){
      const prev=row[i-1];
      if(prev)offset+=prev.width/2+v.width/2+(
        prev.links.has(v)||[...v.links.keys()].some(w=>prev.links.has(w))?50:98);
      v.offset=offset;
      const target=mean(v[side],w=>w.x,v.x);
      const pool={start:i,sum:target-offset,size:1};
      while(pools.length){
        const p=pools.at(-1);
        if(p.sum/p.size<=pool.sum/pool.size)break;
        pools.pop();
        pool.start=p.start;pool.sum+=p.sum;pool.size+=p.size;
      }
      pools.push(pool);
    }
    for(const p of pools)for(let i=p.start;i<p.start+p.size;i++)row[i].x=p.sum/p.size+row[i].offset;
  }

  function arrange(group){
    const rows=Array.from({length:1+Math.max(...group.map(v=>v.level))},()=>[]);
    for(const v of group)rows[v.level].push(v);
    // Narrow placeholders let long connections participate in crossing reduction.
    let budget=group.length*8;
    for(const v of group)for(const [w,weight] of v.links){
      if(w.level<=v.level)continue;
      const span=w.level-v.level-1;
      if(span>budget)continue;
      budget-=span;
      let last=v;
      for(let i=v.level+1;i<=w.level;i++){
        const next=i===w.level?w:{width:12,links:new Map(),up:[],down:[],level:i};
        if(next!==w)rows[i].push(next);
        last.down.push([next,weight]);next.up.push([last,weight]);last=next;
      }
    }
    function index(row){row.forEach((v,i)=>{v.order=i;v.center=i-(row.length-1)/2;});}
    rows.forEach(index);
    const reverse=rows.slice().reverse();
    let best,minimum=Infinity;
    for(let pass=0;pass<8;pass++){
      const side=pass%2?'down':'up';
      for(const row of pass%2?reverse:rows){
        for(const v of row)v.target=mean(v[side],w=>w.center,v.center);
        row.sort((a,b)=>a.target-b.target);
        // Keep same-layer chains together when the upstream order ties.
        const remaining=new Set(row);
        row.length=0;
        for(const start of remaining){
          let v=start;
          while(v){
            remaining.delete(v);row.push(v);
            v=[...v.links.keys()].filter(w=>remaining.has(w)&&w.target===v.target)
              .sort((a,b)=>v.links.get(b)-v.links.get(a)||a.order-b.order)[0];
          }
        }
        index(row);
      }
      let score=crossings(rows)*100;
      for(const v of group)for(const [w,n] of v.links){
        score+=n*Math.abs(v.center-w.center)*(v.level===w.level?3:0.5);
      }
      if(score<minimum){minimum=score;best=rows.map(row=>row.slice());}
    }
    for(const row of best)row.forEach((v,i)=>v.x=(i-(row.length-1)/2)*240);
    for(let pass=0;pass<4;pass++){
      for(const row of best)align(row,'up');
      for(let i=best.length-1;i>=0;i--)align(best[i],'down');
    }
  }

  function backbone(graph,{layerGap=170,priority=()=>0,isMotor=()=>false,isPump=()=>false,width=190,preferSources=false},sizes){
    const vertices=new Map(graph.nodes.map(node=>[node.id,{
      node,width:sizes.get(node.id)||width,assemblyOnly:true,drives:new Set(),in:[],out:[],links:new Map(),up:[],down:[]
    }]));
    for(const edge of graph.edges){
      const a=vertices.get(edge.a),b=vertices.get(edge.b);
      if(!a||!b||a===b)continue;
      a.links.set(b,(a.links.get(b)||0)+1);
      b.links.set(a,(b.links.get(a)||0)+1);
      // Prefer the motor shaft over a shorter control-wire path to a pump.
      if(!edge.directed&&edge.labels?.[0]==='MECHANICAL'){
        if(isMotor(a.node)&&isPump(b.node))b.drives.add(a);
        if(isMotor(b.node)&&isPump(a.node))a.drives.add(b);
      }
      if(edge.directed){
        a.out.push(b);b.in.push(a);
        if(edge.labels?.[0]!=='CONTAINS')a.assemblyOnly=false;
      }
    }
    const result=new Map(),singles=[];
    let left=0,bottom=-1;
    for(const group of components(vertices.values(),v=>v.links.keys())){
      if(group.length===1&&!sizes.has(group[0].node.id)){singles.push(group[0]);continue;}
      rank(group,v=>priority(v.node),preferSources);
      arrange(group);
      const min=Math.min(...group.map(v=>v.x-v.width/2));
      for(const v of group){
        const x=left+v.x-min;
        result.set(v.node.id,{x,y:v.level*layerGap});
        bottom=Math.max(bottom,v.level);
      }
      left+=Math.max(...group.map(v=>v.x+v.width/2))-min+180;
    }
    const columns=Math.ceil(Math.sqrt(singles.length));
    singles.forEach((v,i)=>result.set(v.node.id,{x:i*(width+50),y:(bottom+1+Math.floor(i/columns))*layerGap}));
    return result;
  }
  // Only leaf sensors can leave the backbone. Never suppress an electrical,
  // communication or containment link to make a local group.
  function positions(graph,options={}){
    const {width=190,nodeHeight=80}=options;
    const degree=options.degree||new Map(),leaves=new Map(),hosts=new Map(),sizes=new Map();
    if(!options.degree)for(const {a,b} of graph.edges)for(const id of [a,b])degree.set(id,(degree.get(id)||0)+1);
    for(const e of graph.edges){
      if(!e.directed||e.labels?.[0]!=='DETECTION'||degree.get(e.a)!==1)continue;
      leaves.set(e.a,e.b);
      if(!hosts.has(e.b))hosts.set(e.b,[]);
      hosts.get(e.b).push(e.a);
    }
    if(!leaves.size)return backbone(graph,options,sizes);
    const pitch=width+96;
    for(const [id,items] of hosts)sizes.set(id,width+pitch*Math.min(2,items.length));
    const main=backbone({
      nodes:graph.nodes.filter(n=>!leaves.has(n.id)),
      edges:graph.edges.filter(e=>!leaves.has(e.a))
    },options,sizes);
    // Reserve vertical clearance above and below each row before expanding it.
    const extra=new Map();
    for(const [id,items] of hosts){
      const y=main.get(id).y;
      const half=(Math.ceil(items.length/2)-1)*(nodeHeight+26)/2;
      extra.set(y,Math.max(extra.get(y)||0,half));
    }
    const offsets=new Map();
    let shift=0;
    for(const y of [...new Set([...main.values()].map(p=>p.y))].sort((a,b)=>a-b)){
      const margin=extra.get(y)||0;
      offsets.set(y,shift+margin);
      shift+=2*margin;
    }
    for(const p of main.values())p.y+=offsets.get(p.y);
    for(const [id,items] of hosts){
      const p=main.get(id);
      if(items.length===1)p.x-=pitch/2;
      items.forEach((sensor,i)=>{
        const side=i%2||items.length===1?1:-1;
        const count=Math.ceil((items.length-i%2)/2);
        main.set(sensor,{host:id,x:p.x+side*pitch,y:p.y+(Math.floor(i/2)-(count-1)/2)*(nodeHeight+26)});
      });
    }
    return main;
  }
  // Rank all declared types together, including sensors. Rotate the ranks
  // so horizontal gaps accommodate type cards and relation labels.
  function typeTopology(graph, height){
    const positions=backbone(graph,{width:height+68,layerGap:1,preferSources:true,
      priority:n=>n.id==='Motor'||n.id==='Controller'?2:0,
      isMotor:n=>n.id==='Motor',isPump:n=>n.id==='Pump'},new Map());
    // Count every boundary crossed, including intermediate ones on long links.
    const cuts=new Int32Array(positions.size+1);
    for(const {a,b} of graph.edges){
      const start=positions.get(a).y,end=positions.get(b).y;
      cuts[Math.min(start,end)]++;
      cuts[Math.max(start,end)]--;
    }
    let peak=0,active=0;
    for(const delta of cuts)peak=Math.max(peak,active+=delta);
    const layerGap=390+Math.min(240,Math.max(0,peak-5)*14);
    for(const p of positions.values())[p.x,p.y]=[p.y*layerGap,p.x];
    return {positions,layerGap};
  }
  const api={positions,typeTopology};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.EquipmentLayout=api;
})(globalThis);
