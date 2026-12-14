/* Read-only viewer. All model text is rendered with textContent or escaped SVG text. */
'use strict';
(() => {
  const model = JSON.parse(document.getElementById('model-data').textContent);
  const $ = s => document.querySelector(s);
  const all = s => Array.from(document.querySelectorAll(s));
  const make = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = String(text);
    return e;
  };
  const vals = (item, key) => item.properties.filter(p => p.key === key).flatMap(p => p.values.map(v => v.value));
  const name = item => vals(item, 'name')[0] || item.id || item.labels[0] || '';
  const idKey = (file, id) => JSON.stringify([file, 'node', id]);
  const graphFor = tab => model[tab === 'type' ? 'tbox' : 'abox'];
  const nodeMaps = Object.fromEntries(['abox','tbox'].map(s => [s, new Map(model[s].nodes.map(n => [n.id, n]))]));
  const relationStyles = Object.assign(Object.create(null), {
    CONTAINS: {name:'物理组成',color:'#a6bcb5',dash:true},
    MECHANICAL: {name:'机械连接',color:'#8496a5'},
    ELECTRICAL: {name:'电气连接',color:'#ce8b3b'},
    FLUID: {name:'流体连接',color:'#4298c7'},
    THERMAL: {name:'热力连接',color:'#cd7771'},
    MAGNETIC: {name:'磁路连接',color:'#569ba0'},
    COMMUNICATION: {name:'通信连接',color:'#9b78c2'},
    IS_A: {name:'类型继承',color:'#8ba99f'}
  });
  const palette = ['#7796a6','#8f9a6a','#bd8f79','#7e87ab'];
  for (const edge of model.abox.edges) {
    const type = edge.labels[0];
    if (!relationStyles[type]) relationStyles[type] = {name:type,color:palette[Object.keys(relationStyles).length % palette.length]};
  }
  const labels = Object.assign(Object.create(null), {name:'名称',description:'描述',source_ref:'资料来源',port_a:'第一端点端口',port_b:'第二端点端口',line_id:'线路标识',medium:'介质',protocol:'协议',connection_type:'连接形式'});
  const glyphs = {
    Equipment:'M12 3 21 8 12 13 3 8Z M3 8V18L12 23 21 18V8 M12 13V23',
    Motor:'M4 7H18V19H4Z M18 10H22V16H18 M7 4V7 M15 4V7 M7 11V15 M11 11V15 M15 11V15',
    Pump:'M20 12A8 8 0 1 1 4 12 8 8 0 1 1 20 12 M9 8 16 12 9 16Z M1 12H4 M20 12H23',
    Valve:'M3 6 12 12 3 18Z M21 6 12 12 21 18Z M12 12V3 M8 3H16',
    Actuator:'M3 6H15V18H3Z M15 12H23 M7 6V18 M23 8V16',
    HydraulicCylinder:'M2 7H16V17H2Z M7 7V17 M16 12H23 M23 8V16 M4 4V7 M4 17V20',
    Controller:'M5 5H19V19H5Z M9 9H15V15H9Z M9 1V5 M15 1V5 M9 19V23 M15 19V23 M1 9H5 M1 15H5 M19 9H23 M19 15H23',
    Sensor:'M3 8Q12 -1 21 8 M6 11Q12 5 18 11 M9 14Q12 11 15 14 M12 17V22',
    HydraulicHoist:'M3 4H21 M6 4V20 M18 4V20 M3 20H21 M10 8H14V15H10Z M12 15V20'
  };
  const typeColors = {Equipment:'#7b8c9f',Motor:'#8293a3',Pump:'#188b7c',Valve:'#4298c7',Actuator:'#529ea2',HydraulicCylinder:'#4298c7',Controller:'#9b78c2',Sensor:'#9b78c2',HydraulicHoist:'#688a90'};
  const xml = value => String(value).replace(/[<>&"']/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));
  function nodeImage(item, scope) {
    const type = scope === 'tbox' ? item.id : item.labels.find(t => t !== 'Equipment') || 'Equipment';
    const known=Object.prototype.hasOwnProperty.call(glyphs,type)?type:'Equipment';
    const color = typeColors[known];
    const path = glyphs[known];
    const title = xml(name(item)), identifier = xml(item.id),width=scope==='abox'?190:230,iconX=scope==='abox'?10:14,iconSize=scope==='abox'?30:34,textX=scope==='abox'?52:62,textWidth=width-textX-12;
    const fitted=(value,size)=>Array.from(value.replace(/&[^;]+;/g,'x')).reduce((sum,c)=>sum+(c.charCodeAt(0)>255?size:size*.56),0)>textWidth;
    const text = (x,y,value,size,color) => `<text x="${x}" y="${y}" font-size="${size}" fill="${color}"${fitted(value,size) ? ` textLength="${textWidth}" lengthAdjust="spacingAndGlyphs"` : ''}>${value}</text>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="76" viewBox="0 0 ${width} 76"><g font-family="-apple-system,BlinkMacSystemFont,PingFang SC,Microsoft YaHei,sans-serif"><rect x="${iconX}" y="${(76-iconSize)/2}" width="${iconSize}" height="${iconSize}" rx="8" fill="${color}"/><g transform="translate(${iconX+(iconSize-24)/2} 26)" fill="none" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></g>${text(textX,29,identifier,10.5,'#8295a3')}${text(textX,52,title,scope==='abox'?15:16,'#2b4658')}</g></svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  let tab = 'equipment', filter = 'all', cy = null;
  let selected = {equipment:model.abox.nodes[0]?.key || null, type:model.tbox.nodes[0]?.key || null};
  const graphs = new Map(), collapsed = {equipment:new Set(),type:new Set()};
  let returnFocus = null, toastTimer;
  function toast(text) {
    clearTimeout(toastTimer); $('#toast').textContent = text; $('#toast').hidden = false;
    toastTimer = setTimeout(() => {$('#toast').hidden = true;}, 4500);
  }
  function property(caption, key, value) {
    const row = make('div','property'), k = make('div','key',caption);
    if (key && key !== caption) k.append(make('small','',key));
    row.append(k,make('div','value',value)); return row;
  }
  const displayName = (field,key) => field.name || field.description || key;

  function memberDetails(key,field,group,inherited=false) {
    const block = make('section','member');
    const caption = displayName(field,key);
    const header = make('div','member-heading');
    if (group === 'inputs' || group === 'outputs')
      header.append(make('span','member-tag',group === 'inputs' ? '输入' : '输出'));
    header.append(make('strong','',caption));
    if (inherited) header.append(make('span','member-tag','继承'));
    block.append(header);
    if (caption !== key) block.append(make('code','member-id',key));

    const list = make('dl','member-values');
    function pair(label,value) {
      list.append(make('dt','',label),make('dd','',value));
    }
    if (field.description && field.description !== caption) pair('说明',field.description);
    if (field.data_type) {
      pair('数据类型',field.data_type);
      if (field.unit) pair('单位',field.unit);
      if (group !== 'variables') pair('必填',field.required ? '是' : '否');
      if (group === 'attributes') pair('允许多值',field.multiple ? '是' : '否');
      for (const [attr,symbol] of [['minimum','≥'],['exclusive_minimum','>'],['maximum','≤'],['exclusive_maximum','<']]) {
        if (attr in field) pair(symbol === '≥' || symbol === '>' ? '下限' : '上限',symbol + ' ' + field[attr]);
      }
      if (field.enum) pair('可选值',field.enum.join('、'));
    }
    if (list.childElementCount) block.append(list);
    for (const direction of ['inputs','outputs']) {
      for (const [id,param] of Object.entries(field[direction] || {}))
        block.append(memberDetails(id,param,direction));
    }
    return block;
  }

  function showDefinitions(properties,item) {
    for (const [group,title] of [['attributes','静态属性'],['variables','变量'],['operations','操作']]) {
      const declared = item.definition[group] || {};
      const entries = Object.entries(item.effective[group]);
      entries.sort(([a],[b]) => Number(Object.hasOwn(declared,b)) - Number(Object.hasOwn(declared,a)));
      if (!entries.length) continue;
      const heading = make('h5','member-group',title);
      heading.append(make('span','',entries.length));
      properties.append(heading);
      for (const [key,field] of entries) {
        const own = Object.hasOwn(declared,key);
        properties.append(memberDetails(key,field,group,!own));
      }
    }
  }

  function resetDetails(title, caption, id, icon) {
    $('#detail-title').textContent = title; $('#object-name').textContent = caption;
    $('#object-id').textContent = id || ''; $('#object-icon').textContent = icon;
    $('#details').scrollTop = 0;
    $('#properties-title').hidden = false;
    $('#object-badges').replaceChildren(); $('#object-properties').replaceChildren();
  }
  function showObject(item, scope, isEdge=false) {
    resetDetails(isEdge ? '关系详情' : scope === 'tbox' ? '类型详情' : '设备详情', name(item), item.id, isEdge ? '↔' : '◇');
    const device = scope === 'abox' && !isEdge;
    $('#properties-title').textContent = device ? '静态属性' : item.effective ? '类型定义' : '属性';
    for (const label of item.labels) $('#object-badges').append(make('span','badge',label));
    const properties = $('#object-properties');
    if (isEdge) {
      properties.append(property('第一端点','a',item.a),property('第二端点','b',item.b),property('方向','direction',item.directed ? '->' : '--'));
    }
    if (item.implicit !== undefined) properties.append(property('继承方式','extends',item.implicit ? '默认继承' : '显式继承'));
    function appendProperty(p) {
      const key = p.variable || p.key;
      const caption = device ? displayName(p,key) : labels[key] || key;
      const suffix = p.unit && !p.variable ? ' ' + p.unit : '';
      const row = property(caption,key,p.values.map(v => v.value + (v.type === 'number' ? suffix : '')).join('\n'));
      row.title = [p.description !== caption && p.description, p.variable && p.key].filter(Boolean).join('\n');
      properties.append(row);
    }
    for (const p of item.properties) {
      if (p.variable || (item.effective && p.key === 'name')) continue;
      appendProperty(p);
    }
    if (device) {
      if (!properties.childElementCount) properties.append(make('p','empty-list','无静态属性'));
      const bindings = item.properties.filter(p => p.variable);
      if (bindings.length) {
        properties.append(make('h4','','变量绑定'));
        bindings.forEach(appendProperty);
      }
    }
    if (item.effective) {
      $('#properties-title').hidden = !properties.childElementCount;
      showDefinitions(properties,item);
    }
    if (!properties.childElementCount) properties.append(make('p','empty-list','无记录属性'));
    if (selected[tab] !== undefined) selected[tab] = item.key;
    all('.list-row').forEach(row => {
      const active = row.dataset.key === item.key;
      row.classList.toggle('active',active); row.setAttribute('aria-pressed',String(active));
    });
    if (cy) {cy.$(':selected').unselect(); const element = cy.getElementById(item.key); if (element.length) element.select();}
  }
  function showRule(group) {
    resetDetails('规则详情',group.id,group.predicate,'ƒ'); $('#properties-title').textContent = '规则要素';
    const props = $('#object-properties');
    props.append(property('输出谓词','head',group.predicate));
    const heads = [...new Set(group.clauses.map(c => c.head.text))];
    props.append(property('规则头','head',heads.join('\n')));
    all('.rule-card').forEach(card => card.classList.toggle('rule-selected',card.dataset.key === group.key));
  }
  function closeDrawers() {
    all('.drawer-open').forEach(e => e.classList.remove('drawer-open'));
    document.body.classList.remove('nav-open','details-open');
    $('#show-navigation').setAttribute('aria-expanded','false'); $('#show-details').setAttribute('aria-expanded','false');
    if (returnFocus && document.contains(returnFocus)) returnFocus.focus(); returnFocus = null;
  }
  function openDrawer(id, cls, opener) {
    closeDrawers(); returnFocus = opener; $(id).classList.add('drawer-open'); document.body.classList.add(cls);
    opener.setAttribute('aria-expanded','true'); $(id).querySelector('.drawer-close').focus();
  }
  // Flat, cycle-safe hierarchy rows; a multi-parent object can appear in each parent branch.
  function treeRows(kind) {
    const scope = kind === 'type' ? 'tbox' : 'abox', g = model[scope];
    const children = new Map(g.nodes.map(n => [n.id,[]])), parents = new Set();
    for (const e of g.edges) if (scope === 'tbox' || e.labels[0] === 'CONTAINS') {
      const parent = scope === 'tbox' ? e.b : e.a, child = scope === 'tbox' ? e.a : e.b;
      if (children.has(parent) && children.has(child)) {children.get(parent).push(child); parents.add(child);}
    }
    const result = [];
    function visit(id) {
      const stack = [{id,depth:0,path:new Set()}];
      while (stack.length && result.length < 10000) {
        const n = stack.pop(), node = nodeMaps[scope].get(n.id);
        result.push({node,depth:n.depth,children:children.get(n.id).length > 0});
        if (n.path.has(n.id) || collapsed[kind].has(n.id)) continue;
        const path = new Set(n.path); path.add(n.id);
        for (const child of [...children.get(n.id)].reverse()) stack.push({id:child,depth:n.depth+1,path});
      }
    }
    for (const n of g.nodes) if (!parents.has(n.id)) visit(n.id);
    // A closed cycle has no roots; include it rather than dropping the component.
    const reachable = new Set();
    const walk = roots => {const stack=[...roots];while(stack.length){const id=stack.pop();if(reachable.has(id))continue;reachable.add(id);stack.push(...children.get(id));}};
    walk(g.nodes.filter(n => !parents.has(n.id)).map(n => n.id));
    for (const n of g.nodes) if (!reachable.has(n.id)) {visit(n.id);walk([n.id]);}
    return result;
  }
  function renderLists() {
    for (const kind of ['equipment','type']) {
      const container = $('#' + kind + '-list'); container.replaceChildren();
      const scope = kind === 'type' ? 'tbox' : 'abox';
      for (const row of treeRows(kind)) {
        const node = row.node, b = make('button','list-row'); b.type = 'button';
        b.style.setProperty('--depth',Math.min(row.depth,12)); b.dataset.kind = kind; b.dataset.key = node.key;
        b.dataset.search = (node.id + ' ' + name(node)).toLowerCase();
        b.disabled = tab !== kind; b.setAttribute('aria-pressed',String(selected[kind] === node.key));
        b.classList.toggle('active',tab === kind && selected[kind] === node.key);
        if (row.depth && !row.children) b.append(make('span','tree-elbow'));
        if (row.children) {
          const toggle = make('span','tree-root',collapsed[kind].has(node.id) ? '›' : '⌄');
          b.append(toggle); b.setAttribute('aria-expanded',String(!collapsed[kind].has(node.id)));
          toggle.style.left=`${8+Math.min(row.depth,12)*12}px`;
          toggle.onclick = e => {e.stopPropagation();toggleBranch();};
          function toggleBranch() {if(collapsed[kind].has(node.id))collapsed[kind].delete(node.id);else collapsed[kind].add(node.id);renderLists();}
          b.addEventListener('keydown', e => {if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {e.preventDefault();const close=e.key==='ArrowLeft';if(close)collapsed[kind].add(node.id);else collapsed[kind].delete(node.id);renderLists();}});
        }
        b.append(make('span','row-name',name(node)),make('span','identifier',node.id));
        b.onclick = () => {showObject(node,scope); if(cy){cy.animate({center:{eles:cy.getElementById(node.key)},duration:180});}closeDrawers();};
        container.append(b);
      }
      if (!container.children.length) container.append(make('p','empty-list',model.graph_available ? '无记录' : '模型结构不可用'));
    }
  }
  function exprView(expr) {
    const box = make('div','rule-expression');
    if (expr.kind === 'and' || expr.kind === 'or') {
      const group = make('div','expr-group');
      expr.children.forEach((child,index) => {if(index)group.append(make('div','expr-join',expr.kind==='and'?'且':'或'));group.append(exprView(child));}); box.append(group);
    } else if (expr.kind === 'not') {box.append(make('span','expr-join','非（当前模型中未成立）'),exprView(expr.child));}
    else box.append(make('code','',expr.text));
    return box;
  }
  function commonSubject(group) {
    const candidates = group.clauses.map(c => (c.body.kind==='and'?c.body.children:[c.body]).filter(x=>x.kind==='call' && x.predicate==='instance_of'));
    return candidates[0]?.find(x => candidates.every(list=>list.some(y=>y.text.replace(/\s/g,'')===x.text.replace(/\s/g,'')))) || null;
  }
  function renderRules() {
    const pane=$('#rules-panel'); pane.replaceChildren();
    const heading=make('div','rules-heading'), left=make('div');left.append(make('h2','','规则详情'));
    left.append(make('p','',model.rules.count === null ? '规则条数未统计' : `${model.rules.groups.length} 个规则分组 · ${model.rules.count} 条规则子句`));heading.append(left);pane.append(heading);
    if (!model.rules.supported) {
      const raw=make('div','rule-card raw-rule');raw.append(make('p','',model.rules.reason),make('pre','',model.rules.source));pane.append(raw);return;
    }
    if (!model.rules.groups.length) {pane.append(make('div','empty-state','当前模型未记录项目规则。'));return;}
    for (const group of model.rules.groups) {
      const card=make('article','rule-card');card.tabIndex=0;card.dataset.key=group.key;card.dataset.search=(group.id+' '+group.caption+' '+group.clauses.map(c=>c.source).join(' ')).toLowerCase();
      const head=make('div','rule-card-head'), title=make('div');title.append(make('h3','',group.caption || group.id));if(group.caption)title.append(make('code','',group.id));
      head.append(make('span','rule-icon','ƒ'),title,make('span','rule-count',`${group.clauses.length} 条子句`));card.append(head);
      const flow=make('div','rule-flow'), subject=commonSubject(group);
      const step=(label,cls,content)=>{const e=make('div','flow-step '+cls);e.append(make('span','step-label',label),content);return e;};
      flow.append(step('01 · 适用对象','',subject ? exprView(subject) : make('code','','按完整条件匹配')));
      flow.append(make('span','flow-arrow','→'));
      const bodies=group.clauses.map(c=>{
        if (!subject) return c.body;
        const children=(c.body.kind==='and'?c.body.children:[c.body]).filter(x=>x!==subject && !(x.kind==='call'&&x.text.replace(/\s/g,'')===subject.text.replace(/\s/g,'')));
        return children.length===1?children[0]:children.length?{kind:'and',children}:null;
      });
      let conditions;
      // OR is valid only when the heads are identical. Otherwise keep head/body paired.
      if (new Set(group.clauses.map(c=>c.head.text.replace(/\s/g,''))).size===1) {
        conditions=bodies.some(x=>!x)?make('code','','满足适用对象条件'):exprView(bodies.length===1?bodies[0]:{kind:'or',children:bodies});
      } else {conditions=make('div');group.clauses.forEach(c=>conditions.append(exprView(c.body),make('code','',`⇒ ${c.head.text}`)));}
      flow.append(step('02 · 判断条件','condition',conditions),make('span','flow-arrow','→'));
      const output=make('div');[...new Set(group.clauses.map(c=>c.head.text))].forEach(h=>output.append(make('code','',h)));flow.append(step('03 · 输出','output',output));card.append(flow);
      const details=make('details','rule-source');details.append(make('summary','','查看 Datalog 原文'));
      const pre=make('pre'), code=make('code','',group.clauses.map(c=>c.source).join('\n'));pre.append(code);details.append(pre);card.append(details);
      card.onclick=e=>{if(!e.target.closest('details'))showRule(group);};card.onkeydown=e=>{if(e.target===card && ['Enter',' '].includes(e.key)){e.preventDefault();showRule(group);}};
      pane.append(card);
    }
  }
  // A finite layered fallback handles cycles, forests and multi-parent DAGs without changing edges.
  function layeredPositions(g, type) {
    const children=new Map(g.nodes.map(n=>[n.id,[]])),degree=new Map(g.nodes.map(n=>[n.id,0])),depth=new Map(g.nodes.map(n=>[n.id,0]));
    for(const e of g.edges)if(type||e.labels[0]==='CONTAINS'){
      const p=type?e.b:e.a,c=type?e.a:e.b;if(!children.has(p)||!children.has(c))continue;children.get(p).push(c);degree.set(c,degree.get(c)+1);
    }
    const queue=g.nodes.filter(n=>degree.get(n.id)===0).map(n=>n.id),done=new Set();
    for(let i=0;i<queue.length;i++){const p=queue[i];if(done.has(p))continue;done.add(p);for(const c of children.get(p)){depth.set(c,Math.max(depth.get(c),depth.get(p)+1));degree.set(c,degree.get(c)-1);if(degree.get(c)===0)queue.push(c);}}
    const tiers=new Map();for(const n of g.nodes){const d=depth.get(n.id);if(!tiers.has(d))tiers.set(d,[]);tiers.get(d).push(n);}
    const result=new Map();let row=0;const columns=window.innerWidth<=760?2:4;
    for(const d of [...tiers.keys()].sort((a,b)=>a-b)){const nodes=tiers.get(d);for(let i=0;i<nodes.length;i++){const count=Math.min(columns,nodes.length-Math.floor(i/columns)*columns);result.set(nodes[i].key,{x:((i%columns)-(count-1)/2)*310,y:(row+Math.floor(i/columns))*170});}row+=Math.ceil(nodes.length/columns);}
    return result;
  }
  function elements(scope) {
    const g=model[scope], positions=layeredPositions(g,scope==='tbox');
    return g.nodes.map(n=>({data:{id:n.key,record:n,scope,image:nodeImage(n,scope)},position:positions.get(n.key)})).concat(g.edges.map(e=>({data:{id:e.key,source:idKey(e.source.file,e.a),target:idKey(e.source.file,e.b),record:e,scope,relation:e.labels[0],caption:[e.id,...vals(e,'name')].filter(x=>x!==null&&x!=='').join(' · '),portA:vals(e,'port_a').join(', '),portB:vals(e,'port_b').join(', ')}})));
  }
  const edgeColor=e=>relationStyles[e.data('relation')]?.color || '#8296a3';
  const styles=[
    {selector:'node',style:{shape:'round-rectangle',width:e=>e.data('scope')==='abox'?190:230,height:76,'background-color':'#fff','border-color':'#dce4eb','border-width':1.2,'background-image':'data(image)','background-fit':'contain','background-width':'100%','background-height':'100%','background-image-containment':'inside','overlay-opacity':0}},
    {selector:'edge',style:{'curve-style':'bezier','control-point-step-size':66,width:2,'line-color':edgeColor,'target-arrow-color':edgeColor,'target-arrow-shape':e=>e.data('record').directed?'triangle':'none','arrow-scale':0.8,'line-style':e=>e.data('relation')==='CONTAINS'?'dashed':'solid',label:'data(caption)','font-size':11,color:edgeColor,'text-background-color':'#f9fbfc','text-background-opacity':0.95,'text-background-padding':4,'text-background-shape':'round-rectangle','source-label':'data(portA)','target-label':'data(portB)','source-text-offset':20,'target-text-offset':20,'source-text-margin-x':e=>e.data('routePortX')||0,'target-text-margin-x':e=>e.data('routePortX')||0,'source-text-margin-y':e=>e.data('routePortY')??13,'target-text-margin-y':e=>e.data('routePortY')??13,'text-margin-x':e=>e.data('routeLabelX')||0,'text-margin-y':e=>e.data('routeLabelY')??-8,'overlay-opacity':0}},
    {selector:'edge[relation="IS_A"]',style:{'curve-style':'round-taxi','taxi-direction':'vertical','taxi-turn':'50%','taxi-radius':12,'taxi-turn-min-distance':18}},
    {selector:'edge.route-directed',style:{'curve-style':e=>e.data('routeDirectedStyle')||'round-taxi','source-endpoint':'outside-to-node','target-endpoint':'outside-to-node','taxi-direction':'vertical','taxi-radius':12}},
    {selector:'edge.route-straight',style:{'curve-style':'straight','source-endpoint':e=>e.data('routeSourceEndpoint')||'outside-to-node','target-endpoint':e=>e.data('routeTargetEndpoint')||'outside-to-node'}},
    {selector:'edge.route-orthogonal',style:{'curve-style':'round-segments','edge-distances':'endpoints','source-endpoint':e=>e.data('routeSourceEndpoint')||'outside-to-node','target-endpoint':e=>e.data('routeTargetEndpoint')||'outside-to-node','segment-weights':e=>(e.data('routeWeights')||[0.5]).map(n=>Number(n.toFixed(8))).join(' '),'segment-distances':e=>(e.data('routeDistances')||[0]).map(n=>Number(n.toFixed(8))).join(' '),'segment-radii':12}},
    {selector:'edge.route-arc',style:{'curve-style':'unbundled-bezier','edge-distances':'endpoints','source-endpoint':e=>e.data('routeSourceEndpoint')||'outside-to-node','target-endpoint':e=>e.data('routeTargetEndpoint')||'outside-to-node','control-point-distances':e=>e.data('routeCurveDistance')||26,'control-point-weights':0.5}},
    {selector:'edge.route-curve',style:{'curve-style':'unbundled-bezier','edge-distances':'endpoints','source-endpoint':e=>e.data('routeSourceEndpoint')||'outside-to-node','target-endpoint':e=>e.data('routeTargetEndpoint')||'outside-to-node','control-point-distances':e=>e.data('routeCurveDistance')||66,'control-point-weights':0.5,'loop-direction':e=>(e.data('routeLoopDirection')||30)+'deg'}},
    {selector:'node:selected',style:{'border-color':'#188b7c','border-width':3}},
    {selector:'edge:selected',style:{width:4,'text-outline-color':'#fff','text-outline-width':2}},
    {selector:'.filtered',style:{display:'none'}},
    {selector:'.search-match',style:{'border-color':'#ce9c42','border-width':3}},
    {selector:'edge.search-match',style:{width:4}},
    {selector:'.search-dim',style:{opacity:0.18}}
  ];
  function routeEquipment(graph) {
    if(graph.data('view')!=='equipment')return;
    const nodes=graph.nodes().map(n=>({id:n.id(),...n.position(),width:n.outerWidth(),height:n.outerHeight()}));
    const edges=graph.edges().map(e=>({id:e.id(),source:e.source().id(),target:e.target().id(),directed:e.data('record').directed}));
    const routes=EquipmentRouting.routeEdges(nodes,edges);
    graph.batch(()=>{graph.edges().forEach(e=>{const route=routes.get(e.id());e.data({routeDirectedStyle:route.directedStyle||'round-taxi',routeWeights:route.weights||[0.5],routeDistances:route.distances||[0],routeCurveDistance:route.curveDistance||66,routeLoopDirection:route.loopDirection||30,routeSourceEndpoint:route.sourceEndpoint||'outside-to-node',routeTargetEndpoint:route.targetEndpoint||'outside-to-node',routeLabelX:route.labelX||0,routeLabelY:route.labelY??-8,routePortX:route.portX||0,routePortY:route.portY??13});e.removeClass('route-straight route-orthogonal route-arc route-curve route-directed').addClass('route-'+route.kind);});});
  }
  function mountGraph() {
    if(cy){graphs.set(cy.data('view'),cy);cy.unmount();}
    if(!model.graph_available)return;
    const scope=tab==='type'?'tbox':'abox';
    $('#graph-empty').hidden=model[scope].nodes.length>0;$('#graph-empty').textContent=tab==='type'?'当前模型没有类型节点。':'当前模型没有设备节点。';
    if(graphs.has(tab)){cy=graphs.get(tab);cy.mount($('#cy'));}
    else {
      cy=cytoscape({container:$('#cy'),elements:elements(scope),style:styles,layout:{name:'preset'},minZoom:0.06,maxZoom:2.5,boxSelectionEnabled:false});
      cy.data('view',tab);graphs.set(tab,cy);
      const graph=cy;let routingFrame=null;
      graph.on('position','node',()=>{if(routingFrame!==null)return;routingFrame=requestAnimationFrame(()=>{routingFrame=null;if(!graph.destroyed())routeEquipment(graph);});});
      graph.on('layoutstop',()=>routeEquipment(graph));
      cy.on('tap','node',event=>{showObject(event.target.data('record'),scope);if(innerWidth<=1250)openDrawer('#details','details-open',$('#show-details'));});
      cy.on('tap','edge',event=>{showObject(event.target.data('record'),scope,true);if(innerWidth<=1250)openDrawer('#details','details-open',$('#show-details'));});
    }
    cy.resize();routeEquipment(cy);filterGraph();fit();
    const record=graphFor(tab).nodes.find(n=>n.key===selected[tab])||graphFor(tab).nodes[0];if(record)showObject(record,scope);
  }
  function fit() {if(cy && !$('#graph-panel').hidden && cy.elements().not('.filtered').length){cy.fit(cy.elements().not('.filtered'),Math.min(55,cy.width()*0.08));if(cy.zoom()>1)cy.zoom({level:1,renderedPosition:{x:cy.width()/2,y:cy.height()/2}});}}
  function filterGraph() {
    if(!cy)return;
    cy.batch(()=>{cy.edges().forEach(e=>e.toggleClass('filtered',tab==='equipment'&&filter!=='all'&&e.data('relation')!==filter));});
    const relations=new Set(cy.edges().not('.filtered').map(e=>e.data('relation')));$('#legend').replaceChildren();
    for(const rel of Object.keys(relationStyles))if(relations.has(rel)){const st=relationStyles[rel],span=make('span'),line=make('i',st.dash?'dashed':'');line.style.setProperty('--line',st.color);span.append(line,document.createTextNode(st.name));$('#legend').append(span);}
    $('#legend').hidden=!relations.size;
    $('#graph-hint').textContent=`${cy.nodes().length} 个${tab==='type'?'类型':'设备'} · ${cy.edges().not('.filtered').length} 条${tab==='type'?'继承':'关系'}`;
  }
  function renderFilters() {
    const counts=new Map();for(const edge of model.abox.edges)counts.set(edge.labels[0],(counts.get(edge.labels[0])||0)+1);
    const options=[['all','全部',model.abox.edges.length],...Object.entries(relationStyles).filter(([r])=>counts.has(r)).map(([r,st])=>[r,st.name,counts.get(r)])];
    $('#filters').replaceChildren();for(const [rel,caption,count]of options){const b=make('button','filter'+(filter===rel?' active':''),`${caption} ${count}`);b.dataset.relation=rel;b.setAttribute('aria-pressed',String(filter===rel));b.onclick=()=>{filter=rel;renderFilters();filterGraph();search();};$('#filters').append(b);}
  }
  function search() {
    const q=$('#search').value.trim().toLowerCase(),message=$('#search-result');
    if(tab==='rules'){
      let matches=0;all('.rule-card').forEach(c=>{const hit=!q||c.dataset.search?.includes(q);c.classList.toggle('no-match',!hit);if(hit)matches++;});message.hidden=!q;message.textContent=q?`找到 ${matches} 个规则分组`:'';return;
    }
    if(!cy)return;
    cy.elements().removeClass('search-match search-dim');all('.list-row').forEach(b=>b.classList.remove('search-hit'));
    if(!q){message.hidden=true;return;}
    const matches=cy.elements().not('.filtered').filter(e=>{const r=e.data('record');return [r.id,name(r),r.labels.join(' ')].some(v=>String(v||'').toLowerCase().includes(q));});
    message.hidden=false;message.textContent=`当前视图找到 ${matches.length} 个对象`;
    if(matches.length){cy.elements().not('.filtered').addClass('search-dim');matches.removeClass('search-dim').addClass('search-match');matches.connectedNodes().removeClass('search-dim');const nodes=matches.nodes();if(nodes.length)cy.animate({center:{eles:nodes},duration:180});}
    all('.list-row').forEach(b=>b.classList.toggle('search-hit',b.dataset.search.includes(q)));
  }
  function switchTab(next) {
    tab=next;closeDrawers();document.body.classList.toggle('rules-view',next==='rules');
    all('[data-tab]').forEach(b=>{const active=b.dataset.tab===next;b.classList.toggle('active',active);b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;});
    $('#graph-panel').hidden=next==='rules';$('#rules-panel').hidden=next!=='rules';$('#graph-panel').setAttribute('aria-labelledby',next+'-tab');
    $('#filters').hidden=next!=='equipment'||!model.graph_available;$('#export-png').disabled=next==='rules'||!model.graph_available;
    $('#search').placeholder=next==='rules'?'⌕ 搜索规则 ID 或原文':'⌕ 搜索设备、类型或关系 ID';
    renderLists();
    if(next==='rules'){if(cy)cy.unmount();const first=model.rules.groups[0];if(first)showRule(first);else resetDetails('规则详情','无可视化规则','','ƒ');}
    else mountGraph();search();
  }
  function validationDialog() {
    const pane=$('#validation-content');pane.replaceChildren();
    const report=model.validation;pane.append(make('p','dialog-note',`总体状态：${report.status}`));
    const stages={structure:'结构',mapping:'映射',public_rules:'公共规则',domain_rules:'领域规则'};
    const states={completed:'已完成',not_run:'未运行',not_supported:'不支持',not_applicable:'不适用',failed:'失败'};
    for(const [key,value]of Object.entries(report.checks))pane.append(make('p','dialog-note',`${stages[key]||key}：${states[value]||value}`));
    for(const d of report.diagnostics){const row=make('div','diagnostic '+d.severity);row.append(make('strong','',`${d.id} ${d.code}`),make('div','',d.message),make('div','',d.reason||''));if(d.object_id)row.append(make('div','',`对象：${d.object_id}`));if(d.file)row.append(make('div','',`${d.file}${d.line?':'+d.line:''}`));pane.append(row);}
    if(!report.diagnostics.length)pane.append(make('p','dialog-note','无错误或警告。'));
    if(report.checks.domain_rules==='not_supported')pane.append(make('p','dialog-note','此模型的领域规则未执行，请查看诊断。'));
    pane.append(make('p','dialog-note','外部绑定及工程事实仍需结合接入配置和原始资料审查。'));
    if(model.review_notes.length){pane.append(make('h3','','待核实原文'));for(const note of model.review_notes)pane.append(make('pre','',`${note.file}:${note.line}\n${note.text}`));}
    for(const note of model.notes)pane.append(make('p','dialog-note',note));
    const details=make('details'),summary=make('summary','','查看完整 JSON 报告');details.append(summary,make('pre','',JSON.stringify(report,null,2)));pane.append(details);
    $('#validation-dialog').showModal();
  }
  async function withLegend(blob) {
    const url=URL.createObjectURL(blob),image=new Image();
    try {
      await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=url;});
      const canvas=document.createElement('canvas'),scale=2,spacing=24*scale,pad=16*scale;
      canvas.width=image.naturalWidth;const ctx=canvas.getContext('2d');ctx.font=`${11*scale}px -apple-system, PingFang SC, sans-serif`;
      const visible=new Set(cy.edges().not('.filtered').map(e=>e.data('relation'))),items=[];let x=pad,row=0;
      for(const rel of Object.keys(relationStyles))if(visible.has(rel)){const st=relationStyles[rel],width=ctx.measureText(st.name).width+52*scale;if(x+width>canvas.width-pad&&x>pad){x=pad;row++;}items.push({st,x,row});x+=width;}
      const extra=items.length?(row+1)*spacing+pad:0;canvas.height=image.naturalHeight+extra;ctx.fillStyle='#f9fbfc';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0);
      ctx.font=`${11*scale}px -apple-system, PingFang SC, sans-serif`;ctx.textBaseline='middle';
      for(const {st,x,row}of items){const y=image.naturalHeight+pad+row*spacing;ctx.strokeStyle=st.color;ctx.lineWidth=2*scale;ctx.setLineDash(st.dash?[5*scale,4*scale]:[]);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+22*scale,y);ctx.stroke();ctx.fillStyle='#6d8392';ctx.fillText(st.name,x+29*scale,y);}
      return await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('无法编码 PNG。')),'image/png'));
    }finally{URL.revokeObjectURL(url);}
  }
  async function exportPNG() {
    if(!cy || tab==='rules')return;
    const button=$('#export-png');button.disabled=true;
    try {
      // Ensure node SVG icons have loaded before the canvas export.
      await Promise.all(cy.nodes().map(n=>new Promise(resolve=>{const im=new Image();im.onload=resolve;im.onerror=resolve;im.src=n.data('image');})));
      await new Promise(requestAnimationFrame);
      const image=await cy.png({output:'blob-promise',bg:'#f9fbfc',scale:2,full:false});
      const blob=await withLegend(image);
      const url=URL.createObjectURL(blob),a=make('a');a.href=url;a.download=(model.model.name+'-'+(tab==='type'?'类型拓扑':'设备拓扑')).replace(/[\\/:*?"<>|]/g,'_')+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){toast('PNG 导出失败：'+e.message);}finally{button.disabled=tab==='rules'||!model.graph_available;}
  }
  $('#model-name').textContent=model.model.name;document.title=model.model.name+' · 设备本体模型';
  $('#model-files').textContent=model.model.directory+' / '+model.model.files.map(f=>f.name).join(' + ');
  const status={passed:'已支持检查通过',failed:'校验失败',incomplete:'校验未完成'};
  $('#validation-status').textContent='◷ '+status[model.validation.status];$('#validation-status').classList.add(model.validation.status);
  $('#validation-status').onclick=validationDialog;$('#close-validation').onclick=()=>$('#validation-dialog').close();
  for(const [key,value]of Object.entries(model.counts))$('#total-'+key).textContent=value===null?'—':value;
  $('#equipment-count').textContent=model.counts.equipment??'—';$('#type-count').textContent=model.counts.types??'—';
  all('[data-tab]').forEach(b=>{b.onclick=()=>switchTab(b.dataset.tab);b.onkeydown=e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();const tabs=all('[data-tab]'),i=tabs.indexOf(b);const index=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:tabs.length-1))%tabs.length;switchTab(tabs[index].dataset.tab);tabs[index].focus();}};});
  $('#search').oninput=search;$('#search').onkeydown=e=>{if(e.key==='Escape'){$('#search').value='';search();}};
  $('#show-navigation').onclick=()=>openDrawer('#navigation','nav-open',$('#show-navigation'));
  $('#show-details').onclick=()=>openDrawer('#details','details-open',$('#show-details'));
  all('.drawer-close,.scrim').forEach(e=>e.onclick=closeDrawers);
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape')closeDrawers();
    const drawer=document.querySelector('.drawer-open');
    if(e.key==='Tab'&&drawer){const focusable=Array.from(drawer.querySelectorAll('button:not([disabled]),input:not([disabled])'));const first=focusable[0],last=focusable[focusable.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}
  });
  $('#fit-graph').onclick=fit;$('#fit-small').onclick=fit;
  $('#relayout').onclick=()=>{if(!cy)return;if(tab==='type'||filter==='CONTAINS'){const pos=layeredPositions(graphFor(tab),tab==='type');cy.nodes().positions(n=>pos.get(n.id()));fit();}else{cy.layout({name:'cose',animate:false,randomize:false,nodeRepulsion:()=>160000,idealEdgeLength:()=>220,nodeOverlap:40,numIter:700,padding:50,stop:fit}).run();}};
  $('#zoom-in').onclick=()=>{if(cy)cy.zoom({level:Math.min(cy.maxZoom(),cy.zoom()*1.2),renderedPosition:{x:cy.width()/2,y:cy.height()/2}});};
  $('#zoom-out').onclick=()=>{if(cy)cy.zoom({level:Math.max(cy.minZoom(),cy.zoom()/1.2),renderedPosition:{x:cy.width()/2,y:cy.height()/2}});};
  $('#export-png').onclick=exportPNG;
  let lastWidth=innerWidth;
  new ResizeObserver(()=>{if(cy&&tab!=='rules'){cy.resize();if(Math.abs(lastWidth-innerWidth)>120){lastWidth=innerWidth;fit();}}}).observe($('#graph-panel'));
  window.addEventListener('resize',closeDrawers);
  renderRules();renderFilters();
  if(!model.graph_available){document.body.classList.add('graph-unavailable');$('#cy').hidden=true;$('#graph-empty').hidden=false;$('#graph-empty').textContent='模型文件缺失、无法解析或存在结构错误，未构造部分拓扑。请点击模型名称旁的校验状态查看诊断。';$('#graph-hint').hidden=true;$('#legend').hidden=true;$('.graph-tools').hidden=true;}
  else if(!model.abox.nodes.length){$('#graph-empty').hidden=false;$('#graph-empty').textContent='当前模型没有设备节点。';}
  switchTab('equipment');
})();
