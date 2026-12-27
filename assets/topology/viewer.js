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
  const nodeTitle = item => name(item) + (item.model_link ? ' ↗' : '');
  const idKey = (file, id) => JSON.stringify([file, 'node', id]);
  const graphFor = tab => model[tab === 'type' ? 'tbox' : 'abox'];
  const nodeMaps = Object.fromEntries(['abox','tbox'].map(s => [s, new Map(model[s].nodes.map(n => [n.id, n]))]));
  const memberships = new Map();
  for (const group of model.abox.groups || []) {
    const type = group.labels[0];
    for (const id of vals(group,'members')) {
      if (!memberships.has(type)) memberships.set(type,new Map());
      const index = memberships.get(type);
      if (!index.has(id)) index.set(id,[]);
      index.get(id).push(group);
    }
  }
  const groupTypes = Object.entries(model.tbox.group_types || {}).filter(([id])=>memberships.has(id));
  const groupSelect = $('#group-type');
  for (const [id,spec] of groupTypes) {
    const option = make('option','',spec.name);
    option.value = id;
    option.title = spec.description || id;
    groupSelect.append(option);
  }
  let showGroups = true;
  const relationStyles = Object.assign(Object.create(null), {
    CONTAINS: {name:'物理组成',color:'#a6bcb5',dash:true},
    MECHANICAL: {name:'机械连接',color:'#8496a5'},
    ELECTRICAL: {name:'电气连接',color:'#ce8b3b'},
    FLUID: {name:'流体连接',color:'#4298c7'},
    THERMAL: {name:'热力连接',color:'#cd7771'},
    MAGNETIC: {name:'磁路连接',color:'#569ba0'},
    COMMUNICATION: {name:'通信连接',color:'#9b78c2'},
    DETECTION: {name:'检测连接',color:'#7f9c65',dash:true},
    IS_A: {name:'类型继承',color:'#8ba99f'}
  });
  const palette = ['#7796a6','#8f9a6a','#bd8f79','#7e87ab'];
  for (const edge of model.abox.edges) {
    const type = edge.labels[0];
    if (!relationStyles[type]) relationStyles[type] = {name:type,color:palette[Object.keys(relationStyles).length % palette.length]};
  }
  const connections = model.tbox.connections || [];
  const declarations = model.tbox.relations || {};
  const connectionCounts = new Map();
  for (const {id} of connections) {
    connectionCounts.set(id,(connectionCounts.get(id)||0)+1);
    if (!relationStyles[id]) relationStyles[id]={name:id,color:palette[Object.keys(relationStyles).length % palette.length]};
  }
  const connectionName = id => declarations[id]?.name || relationStyles[id]?.name || id;
  let topologyMode=false, connectionFilter=new Set(connectionCounts.keys()), typeFocus=null;
  let showIsolated=false, connectionLabels='auto';
  const inTopology = () => tab==='type' && topologyMode;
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
  const fontFamily='-apple-system,BlinkMacSystemFont,PingFang SC,Microsoft YaHei,sans-serif';
  const titleSize=15, lineHeight=19;
  const context=document.createElement('canvas').getContext('2d');
  const layouts=new WeakMap();
  function textWidth(value,size){
    if(context){
      context.font=size+'px '+fontFamily;
      return context.measureText(value).width;
    }
    return Array.from(value).reduce((w,c)=>w+size*(c.charCodeAt(0)>255?1:.58),0);
  }
  function nodeLayout(item,scope){
    if(layouts.has(item))return layouts.get(item);
    const device=scope==='abox', width=device?190:230, textX=device?52:62;
    const available=width-textX-12, lines=[];
    for(const paragraph of nodeTitle(item).split(/\r?\n/)){
      let line='';
      for(const char of paragraph){
        if(line && textWidth(line+char,titleSize)>available){
          lines.push(line);
          line='';
        }
        line+=char;
      }
      lines.push(line);
    }
    const identifier=item.members?item.kind+'分组':String(item.id);
    const idSize=10.5*Math.min(1,available/Math.max(1,textWidth(identifier,10.5)));
    const height=76+Math.max(0,lines.length-2)*lineHeight;
    const layout={width,textX,lines,identifier,idSize,height};
    layouts.set(item,layout);
    return layout;
  }
  function maxHeight(g,scope){
    return g.nodes.reduce((h,n)=>Math.max(h,nodeLayout(n,scope).height),76);
  }
  const badgeColors={
    assembly:['#ffffff','#08776a'],
    open:['#07695e','#e1f5ef','#54a798'],
    series:['#974b0b','#fff0dc'],
    parallel:['#315ba3','#e5efff'],
    subtypes:['#137969','#e0f4ef']
  };
  // Use node-local coordinates so the top and right edges stay flush at every zoom.
  function badgeImage(width,label,kind){
    if(!label)return '';
    const [ink,fill,stroke]=badgeColors[kind], inset=stroke?0.5:0;
    const w=52+8*(label.split(' ')[1].length-1);
    return `<g transform="translate(${width-w} 0)">
      <rect x="${inset}" y="${inset}" width="${w-2*inset}" height="${19-2*inset}" rx="${8-inset}" fill="${fill}" stroke="${stroke||'none'}"/>
      <text x="${w/2}" y="14" text-anchor="middle" font-size="13" font-weight="bold" fill="${ink}">${xml(label)}</text>
    </g>`;
  }
  function nodeImage(item, scope, badge='', kind='') {
    const type = scope === 'tbox' ? item.id : item.labels[0] || 'Equipment';
    const known=Object.hasOwn(glyphs,type)?type:
      Object.keys(glyphs).find(k=>k!=='Equipment'&&typeFamily(k).has(type))||'Equipment';
    const color = typeColors[known];
    const path = glyphs[known];
    const {width,textX,lines,identifier,idSize,height:nodeHeight}=nodeLayout(item,scope);
    const iconX=scope==='abox'?10:14,iconSize=scope==='abox'?30:34;
    const text=(y,value,size,ink)=>`<text x="${textX}" y="${y}" font-size="${size}" fill="${ink}">${xml(value)}</text>`;
    const firstY=lines.length===1?52:48;
    const title=lines.map((line,i)=>text(firstY+i*lineHeight,line,titleSize,'#2b4658')).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${nodeHeight}" viewBox="0 0 ${width} ${nodeHeight}"><g font-family="${fontFamily}"><rect x="${iconX}" y="${(nodeHeight-iconSize)/2}" width="${iconSize}" height="${iconSize}" rx="8" fill="${color}"/><g transform="translate(${iconX+(iconSize-24)/2} ${(nodeHeight-24)/2})" fill="none" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></g>${text(29,identifier,idSize,'#8295a3')}${title}${badgeImage(width,badge,kind)}</g></svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  // Index original edges, independent of canvas filters, folding and projections.
  const incident = new Map(model.abox.nodes.map(n => [n.id, []]));
  const relationCounts = new Map();
  for (const edge of model.abox.edges) {
    const relation = edge.labels[0];
    incident.get(edge.a).push(edge);
    if (edge.a !== edge.b) incident.get(edge.b).push(edge);
    relationCounts.set(relation, (relationCounts.get(relation) || 0) + 1);
  }
  const relationTypes = Object.keys(relationStyles).filter(relation => relationCounts.has(relation));
  let activeRelations = new Set(relationTypes);
  const allRelations = () => activeRelations.size === relationTypes.length;
  let tab = 'equipment', cy = null, popupTrigger = null;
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
      if (field.range) {
        const range = field.range;
        if ('min' in range) pair('下限',(range.min_inclusive === false ? '> ' : '≥ ') + range.min);
        if ('max' in range) pair('上限',(range.max_inclusive === false ? '< ' : '≤ ') + range.max);
      }
      if (field.enum) pair('可选值',field.enum.join('、'));
      if (field.role) pair('变量用途',field.role);
      if (field.binding_template) pair('绑定模板',field.binding_template);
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
      const order = group === 'attributes' ? 1 : -1;
      entries.sort(([a],[b]) => order * (Number(Object.hasOwn(declared,a)) - Number(Object.hasOwn(declared,b))));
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

  // Only explicit device labels count, without inherited types.
  const devicesByType = new Map();
  for (const device of model.abox.nodes) {
    for (const label of new Set(device.labels)) {
      if (!devicesByType.has(label)) devicesByType.set(label, []);
      devicesByType.get(label).push(device);
    }
  }
  function nodeBadge(target, kind, label) {
    const badge = make('button','badge',label);
    badge.type = 'button';
    badge.title = (kind === 'type' ? '查看类型详情 · ' : '查看设备详情 · ') + name(target) + ' (' + target.id + ')';
    badge.onclick = () => {
      $('#search').value = '';
      if (tab !== kind) switchTab(kind);
      else search(false);
      locateNode(target,kind);
    };
    return badge;
  }
  function relationGroup(title, count) {
    const group = make('div','relation-group');
    const heading = make('h5','member-group',title);
    heading.append(make('span','',count));
    group.append(heading);
    $('#object-relations').hidden = false;
    $('#relation-groups').append(group);
    return group;
  }

  function showDeviceRelations(id) {
    const edges = incident.get(id) || [];
    const groups = [
      ['物理组成', edges.filter(e => e.labels[0] === 'CONTAINS')],
      ['专业连接', edges.filter(e => e.labels[0] !== 'CONTAINS')]
    ];
    for (const [title, records] of groups) {
      if (!records.length) continue;
      const group = relationGroup(title, records.length);
      const peers = new Map();
      const details = make('details','relation-details');
      details.append(make('summary','','关系明细'));
      for (const edge of records) {
        const type = edge.labels[0], outgoing = edge.a === id;
        const target = nodeMaps.abox.get(outgoing ? edge.b : edge.a);
        const label = type === 'CONTAINS' ?
          (outgoing ? '包含部件' : '所属总成') : relationStyles[type].name;
        const arrow = !edge.directed ? '—' : outgoing ? '→' : '←';
        if (!peers.has(target.id)) {
          peers.set(target.id,nodeBadge(target,'equipment',name(target)));
        }
        const row = make('div','relation-row');
        row.append(make('strong','',label+' '+arrow+' '+name(target)),
          make('div','relation-path',type+' · '+edge.id),
          make('div','relation-path',edge.a+(edge.directed ? ' → ' : ' — ')+edge.b));
        for (const p of edge.properties) {
          row.append(property(labels[p.key] || p.key,p.key,p.values.map(v=>v.value).join('、')));
        }
        details.append(row);
      }
      group.append(relatedBadges(peers.values()),details);
    }
    if (!edges.length) {
      $('#object-relations').hidden = false;
      $('#relation-groups').append(make('p','empty-list','暂无关联关系'));
    }
  }

  function relatedBadges(badges) {
    const list = make('div','badges related-devices');
    for (const badge of badges) list.append(badge);
    if (!list.childElementCount) list.append(make('span','empty-list','暂无直接关联的设备'));
    return list;
  }

  function showRelatedDevices(typeId) {
    const devices = devicesByType.get(typeId) || [];
    const badges = devices.map(device => nodeBadge(device,'equipment',name(device)));
    relationGroup('关联设备',devices.length).append(relatedBadges(badges));
  }

  function resetDetails(title, caption, id, icon) {
    $('#detail-title').textContent = title; $('#object-name').textContent = caption;
    $('#object-id').textContent = id || ''; $('#object-icon').textContent = icon;
    $('#details').scrollTop = 0;
    $('#object-relations').hidden = true;
    $('#relation-groups').replaceChildren();
    $('#properties-title').hidden = false;
    $('#object-tools').hidden = true;
    $('#object-badges').replaceChildren(); $('#object-properties').replaceChildren();
  }
  function showObject(item, scope, isEdge=false) {
    resetDetails(isEdge ? '关系详情' : scope === 'tbox' ? '类型详情' : '设备详情', name(item), item.id, isEdge ? '↔' : '◇');
    const device = scope === 'abox' && !isEdge;
    $('#properties-title').textContent = device ? '静态属性' : item.effective ? '类型定义' : '属性';
    for (const label of item.labels) {
      const target = device && nodeMaps.tbox.get(label);
      $('#object-badges').append(target ? nodeBadge(target,'type',label) : make('span','badge',label));
    }
    const properties = $('#object-properties');
    if (item.model_link) {
      const {path, href, available} = item.model_link;
      const link = make('a','model-link','打开设备本体 ↗');
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.title = path;
      properties.append(link, property('模型目录','model_ref',path));
      if (!available) properties.append(make('p','empty-list','生成时未找到目标页面，请先生成该模型的拓扑页。'));
    }
    if(item.links){
      $('#object-name').textContent=item.members?name(item):'聚合连线';
      $('#detail-title').textContent=item.members?'聚合详情':'聚合连线';
      $('#object-id').textContent=item.members?item.kind+' '+item.members.length:'仅用于展示';
      $('#properties-title').textContent=item.members?'成员设备':'原始关系';
      if(item.members){
        for(const member of item.members)properties.append(property(member.id,'',name(member)));
        properties.append(make('h4','','原始关系'));
      }
      for(const link of item.links)properties.append(property(link.id,'',link.a+(link.directed?' → ':' — ')+link.b));
    }else if (isEdge && inTopology()) {
      const spec=declarations[item.id];
      $('#object-name').textContent=connectionName(item.id);
      $('#properties-title').textContent='声明约束';
      const direction={directed:'有向 →',undirected:'无向 —'}[spec.direction] || '有向或无向';
      for (const [key,title] of [['a','第一端点'],['b','第二端点']]) {
        const node=nodeMaps.tbox.get(item[key]);
        properties.append(property(title,key,name(node)+' · '+node.id));
      }
      properties.append(property('方向','direction',direction),property('声明位置','',item.source.file+':'+item.source.line));
      if(spec.description)properties.append(property('说明','description',spec.description));
      for(const [key,field] of Object.entries(spec.attributes))properties.append(memberDetails(key,field,'attributes'));
    }else if (isEdge) {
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
    const fields = item.properties.filter(p => !p.variable && !(item.effective && p.key === 'name'));
    if (device) fields.sort((a,b) => Number(!!b.inherited) - Number(!!a.inherited));
    fields.forEach(appendProperty);
    if (device&&!item.links) {
      showDeviceRelations(item.id);
      if (!properties.childElementCount) properties.append(make('p','empty-list','无静态属性'));
      const bindings = item.properties.filter(p => p.variable);
      if (bindings.length) {
        properties.append(make('h4','','变量绑定'));
        bindings.forEach(appendProperty);
      }
    }
    if (device && !item.links) {
      const rows = [];
      for (const [type,spec] of groupTypes) {
        const groups = memberships.get(type).get(item.id);
        if (groups) rows.push(property(spec.name,type,groups.map(g=>name(g)+' · '+g.id).join('\n')));
      }
      if (rows.length) properties.append(make('h4','','分组归属'),...rows);
    }
    if (item.effective) {
      $('#properties-title').hidden = !properties.childElementCount;
      showDefinitions(properties,item);
      showRelatedDevices(item.id);
    }
    if (!properties.childElementCount) properties.append(make('p','empty-list','无记录属性'));
    selected[tab] = item.key;renderObjectTools(item);renderFocusMenu(item);
    all('.list-row').forEach(row => {
      const active = row.dataset.key === item.key;
      row.classList.toggle('active',active); row.setAttribute('aria-pressed',String(active));
    });
    if (cy) {cy.$(':selected').unselect(); const element = cy.getElementById(item.key); if (element.length) element.select();}
  }
  function showRule(group) {
    resetDetails('规则视图',group.id,group.predicate,'ƒ'); $('#properties-title').textContent = '规则要素';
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
    closePopup(); closeDrawers(); returnFocus = opener; $(id).classList.add('drawer-open'); document.body.classList.add(cls);
    opener.setAttribute('aria-expanded','true'); $(id).querySelector('.drawer-close').focus();
  }
  // Flat, cycle-safe hierarchy rows; a multi-parent object can appear in each parent branch.
  function treeRows(kind) {
    const scope = kind === 'type' ? 'tbox' : 'abox';
    const {children,roots}=trees[kind];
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
    for(const root of roots)visit(root);
    return result;
  }
  function renderLists() {
    for (const kind of ['equipment','type']) {
      const container = $('#' + kind + '-list'); container.replaceChildren();
      for (const row of treeRows(kind)) {
        const node = row.node, b = make('button','list-row'); b.type = 'button';
        b.style.setProperty('--depth',Math.min(row.depth,12)); b.dataset.kind = kind; b.dataset.key = node.key;
        b.dataset.search = (node.id + ' ' + name(node)).toLowerCase();
        b.disabled = tab !== kind && tab !== 'bindings'; b.setAttribute('aria-pressed',String(selected[kind] === node.key));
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
        b.append(make('span','row-name',nodeTitle(node)),make('span','identifier',node.id));
        b.onclick = () => {
          if (tab === 'bindings') switchTab(kind);
          locateNode(node,kind);
        };
        container.append(b);
      }
      if (!container.children.length) container.append(make('p','empty-list',model.graph_available ? '无记录' : '模型结构不可用'));
    }
  }
  function locateNode(node,kind) {
    if(cy?.getElementById(node.key).hasClass('filtered')){
      if(inTopology()){
        typeFocus=null;
        connectionFilter=new Set(connectionCounts.keys());
        showIsolated=!connections.some(e=>e.a===node.id||e.b===node.id);
      }else folded[kind].clear();
      if(kind==='equipment'){
        const changedScope = !allRelations() || focusId !== null || grouping.size;
        resetGroups();assemblyBaseline=null;activeRelations=new Set(relationTypes);focusId=null;previousFolds=null;
        if(changedScope)toast('已显示全部关系并退出局部查看，以定位所选设备');
      }
      filterGraph();search();
    }
    showObject(node,kind==='type'?'tbox':'abox');
    if(cy)cy.animate({center:{eles:cy.getElementById(node.key)},duration:180});
    closeDrawers();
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
  // Build once from the complete model. An unbound peer can be a link but never a row.
  const roleNames = new Map([
    ['setpoint','设定值'], ['measured','实测值'], ['status','状态值'],
    ['calculated','计算值'], ['alarm','告警值'], ['unspecified','未指定']
  ]);
  let bindingRows, bindingQuery = '';
  function indexBindings() {
    const types = new Map(), roles = new Set(), rows = [];
    for (const device of model.abox.nodes) {
      const entries = device.properties.filter(p => p.variable).flatMap(p =>
        p.values.filter(v => String(v.value).trim()).map(v =>
          ({label:p.name || p.variable, key:p.variable, path:v.value,
            role:p.role || 'unspecified', dataType:p.data_type, description:p.description})));
      if (!entries.length) continue;
      const ids = device.labels;
      for (const id of ids) types.set(id,nodeMaps.tbox.has(id) ? name(nodeMaps.tbox.get(id)) : id);
      const type = ids.map(id => types.get(id)).join('、');
      const peers = new Map();
      for (const edge of incident.get(device.id)) {
        if (edge.labels[0] !== 'DETECTION') continue;
        const outgoing = edge.a === device.id;
        const peer = nodeMaps.abox.get(outgoing ? edge.b : edge.a);
        const arrow = !edge.directed ? '—' : outgoing ? '→' : '←';
        peers.set(arrow + peer.id, {peer, label:arrow + ' ' + peer.id + ' ' + name(peer)});
      }
      for (const entry of entries) {
        roles.add(entry.role);
        entry.text = [entry.label,entry.key,entry.path,entry.role,roleNames.get(entry.role),
          entry.dataType,entry.description].join(' ').toLowerCase();
      }
      const text = [device.id,name(device),type,...ids,
        ...Array.from(peers.values(),p => p.label)].join(' ').toLowerCase();
      rows.push({device,ids,type,entries,peers,text});
    }
    for (const [id,label] of types) {
      const option = make('option','',label);
      option.value = id;
      $('#binding-type').append(option);
    }
    for (const role of roles) {
      const option = make('option','',roleNames.get(role) || role);
      option.value = role;
      $('#binding-role').append(option);
    }
    return rows;
  }
  function renderBindings(q) {
    bindingRows ??= indexBindings();
    const type = $('#binding-type').value, detection = $('#binding-detection').checked;
    const selectedRole = $('#binding-role').value;
    const words = q.split(/\s+/);
    const body = $('#binding-rows');
    body.replaceChildren();
    let devices = 0, count = 0;
    for (const row of bindingRows) {
      const {device,peers} = row;
      if ((type && !row.ids.includes(type)) || (detection && !peers.size)) continue;
      const entries = selectedRole ? row.entries.filter(e => e.role === selectedRole) : row.entries;
      if (!entries.length || !words.every(word =>
        row.text.includes(word) || entries.some(e => e.text.includes(word)))) continue;
      devices++;
      count += entries.length;
      const shared = content => {
        const cell = make('td');
        cell.rowSpan = entries.length;
        cell.append(content);
        return cell;
      };
      entries.forEach(({label,key,path,role,dataType,description},i) => {
        const tr = make('tr');
        if (!i) tr.append(shared(row.type),shared(nodeBadge(device,'equipment',device.id)),
          shared(nodeBadge(device,'equipment',name(device))));
        const variable = make('td','',label), point = make('td');
        if (label !== key) variable.append(make('small','',key));
        const copy = make('button','binding-path',path);
        copy.title = '复制外部变量标识';
        copy.onclick = async () => {
          try { await navigator.clipboard.writeText(path); toast('已复制外部变量标识'); }
          catch { toast('无法访问剪贴板，请选中外部变量标识手动复制'); }
        };
        point.append(copy);
        const usage = make('td'), tag = make('span','role-tag',roleNames.get(role) || role);
        tag.dataset.role = role;
        if (role !== 'unspecified') tag.title = role;
        usage.append(tag);
        tr.append(variable,point,usage,make('td','',dataType || '—'),
          make('td','',description || '—'));
        if (!i) {
          const links = shared(peers.size ? '' : '—');
          for (const item of peers.values()) links.append(nodeBadge(item.peer,'equipment',item.label));
          tr.append(links);
        }
        body.append(tr);
      });
    }
    $('#binding-count').textContent = `显示 ${devices} / ${bindingRows.length} 台已绑定设备 · ${count} 项绑定`;
    $('#binding-empty').hidden = devices > 0;
    $('#binding-empty').textContent = !model.graph_available ? '模型不可用，请查看校验诊断。' :
      bindingRows.length ? '没有匹配的设备，请调整搜索或筛选条件。' : '当前模型没有已绑定变量的设备。';
  }

  function renderRules() {
    const pane=$('#rules-panel'); pane.replaceChildren();
    const heading=make('div','rules-heading'), left=make('div');left.append(make('h2','','规则视图'));
    left.append(make('p','',model.rules.count === null ? '规则条数未统计' : `${model.rules.groups.length} 个规则分组 · ${model.rules.count} 条规则子句`));heading.append(left);pane.append(heading);
    if (!model.rules.supported) {
      const raw=make('div','rule-card raw-rule');raw.dataset.search=model.rules.source.toLowerCase();raw.append(make('p','',model.rules.reason),make('pre','',model.rules.source));pane.append(raw);return;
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
  // Fold only the display graph. A shared child survives through any open parent.
  function hierarchy(kind) {
    const g=graphFor(kind), children=new Map(g.nodes.map(n=>[n.id,[]])), parents=new Set();
    for(const e of g.edges) if(kind==='type'||e.labels[0]==='CONTAINS'){
      const [p,c]=kind==='type'?[e.b,e.a]:[e.a,e.b];
      if(children.has(p)&&children.has(c)){children.get(p).push(c);parents.add(c);}
    }
    const roots=g.nodes.map(n=>n.id).filter(id=>!parents.has(id));
    function walk(closed, seeds=roots, seen=new Set()){
      const queue=[...seeds];
      for(let i=0;i<queue.length;i++){
        const id=queue[i];
        if(seen.has(id))continue;
        seen.add(id);
        if(!closed.has(id))queue.push(...(children.get(id)||[]));
      }
      return seen;
    }
    const reached=walk(new Set());
    for(const id of children.keys())if(!reached.has(id)){roots.push(id);walk(new Set(),[id],reached);}
    return {children,roots,walk};
  }
  const trees={equipment:hierarchy('equipment'),type:hierarchy('type')};
  const families=new Map();
  function typeFamily(id){
    if(!families.has(id))families.set(id,trees.type.walk(new Set(),[id]));
    return families.get(id);
  }
  const branches=kind=>[...trees[kind].children].filter(([,v])=>v.length).map(([k])=>k);
  const connected=new Set(model.abox.edges.filter(e=>e.labels[0]!=='CONTAINS').flatMap(e=>[e.a,e.b]));
  const grouping = new Set();
  let assemblyBaseline = null;
  const expandedGroups = new Map([['并联', new Set()], ['串联', new Set()]]);
  const defaultFolds=()=>new Set(branches('equipment').filter(id=>trees.equipment.children.get(id).every(c=>!connected.has(c)&&!trees.equipment.children.get(c).length)));
  const defaultTypeFolds = new Set(branches('type').filter(id=>!trees.type.roots.includes(id)));
  const folded = {equipment: defaultFolds(), type: new Set(defaultTypeFolds)};
  let focusId=null,hops=1,previousFolds=null;
  function focusOn(id,distance){
    if (grouping.size) {
      toast('先取消并联和串联聚合，再查看邻域');
      return false;
    }
    if (focusId === null) {
      previousFolds = new Set(folded.equipment);
      folded.equipment.clear();
    }
    focusId = id;
    hops = distance;
    return true;
  }
  function visibleConnections(){
    const edges=connections.filter(e=>connectionFilter.has(e.id) &&
      (typeFocus===null||e.a===typeFocus||e.b===typeFocus));
    const ids=new Set(edges.flatMap(e=>[e.a,e.b]));
    if(typeFocus!==null)ids.add(typeFocus);
    const nodes=showIsolated && typeFocus===null ? model.tbox.nodes : model.tbox.nodes.filter(n=>ids.has(n.id));
    return {nodes,edges};
  }
  function visibleGraph(){
    if(inTopology())return visibleConnections();
    const g=graphFor(tab), types=tab==='type', subset=!types&&!allRelations();
    let ids=trees[tab].walk(folded[tab]);
    let edges=g.edges.filter(e=>{
      if(!ids.has(e.a)||!ids.has(e.b)||(subset&&!activeRelations.has(e.labels[0])))return false;
      if(types||e.labels[0]==='CONTAINS')return !folded[tab].has(types?e.b:e.a);
      return true;
    });
    if(subset){
      ids=new Set(edges.flatMap(e=>[e.a,e.b]));
      if(activeRelations.has('CONTAINS'))for(const id of trees.equipment.roots)if(trees.equipment.children.get(id).length)ids.add(id);
    }
    if(!types&&focusId!==null){
      let near=new Set([focusId]);
      for(let i=0;i<hops;i++){
        const next=new Set(near);
        for(const e of edges)if(near.has(e.a)||near.has(e.b)){next.add(e.a);next.add(e.b);}
        near=next;
      }
      ids=near;edges=edges.filter(e=>ids.has(e.a)&&ids.has(e.b));
    }
    return {nodes:g.nodes.filter(n=>ids.has(n.id)),edges};
  }

  // Place each parent midway between its outer children. Use longest path
  // ranks for multiple inheritance, keeping every original cross-link.
  function typePositions(g){
    const nodeHeight=maxHeight(g,'tbox');
    const ids=g.nodes.map(n=>n.id), degree=new Map(ids.map(id=>[id,0]));
    const kids=new Map(ids.map(id=>[id,[]])), rank=new Map(ids.map(id=>[id,0]));
    for(const {a,b} of g.edges){kids.get(b).push(a);degree.set(a,degree.get(a)+1);}
    const queue=ids.filter(id=>!degree.get(id)), parent=new Map();
    for(let i=0;i<queue.length;i++){
      const p=queue[i];
      for(const c of kids.get(p)){
        if(rank.get(c)<=rank.get(p)){rank.set(c,rank.get(p)+1);parent.set(c,p);}
        degree.set(c,degree.get(c)-1);
        if(!degree.get(c))queue.push(c);
      }
    }
    // Keep invalid cyclic input inspectable.
    for(const id of ids)if(degree.get(id))parent.delete(id);
    const pos=new Map(), stack=ids.filter(id=>!parent.has(id)).reverse().map(id=>[id,false]);
    let row=0;
    while(stack.length){
      const [id,done]=stack.pop(), children=kids.get(id).filter(c=>parent.get(c)===id);
      if(!done&&children.length){
        stack.push([id,true]);
        for(const c of children.reverse())stack.push([c,false]);
      }else{
        const y=children.length?(pos.get(children[0]).y+pos.get(children.at(-1)).y)/2:row++*(nodeHeight+20);
        pos.set(id,{x:rank.get(id)*310,y});
      }
    }
    return pos;
  }

  function supplyNode(node){
    return node.labels.some(label=>typeFamily('PowerSupply').has(label)||typeFamily('Controller').has(label));
  }
  function equipmentPositions(g,layerGap,degree,entries=new Set()){
    const priority=node=>{
      if(node.id===focusId)return 3;
      const has=type=>node.labels.some(label=>typeFamily(type).has(label));
      return entries.has(node.id)||supplyNode(node)?2:has('Pipe')?1:0;
    };
    const isa=type=>node=>node.labels.some(label=>typeFamily(type).has(label));
    return EquipmentLayout.positions(g,{priority,layerGap,degree,nodeHeight:maxHeight(g,'abox'),
      isMotor:isa('Motor'),isPump:isa('Pump')});
  }
  const mobileLayout = window.matchMedia('(max-width: 760px)');
  // Cytoscape allows one parent per node. Frame each distinct membership set once.
  function groupedLayout(g,layerGap,degree) {
    const buckets = new Map(), owner = new Map(), framesBySet = new Map();
    const index = memberships.get(groupSelect.value);
    function frameFor(member) {
      const groups = index.get(member.id);
      if (!groups) return undefined;
      const key = JSON.stringify(['frame',groups.map(g=>g.id)]);
      if (!framesBySet.has(key)) framesBySet.set(key,{key,caption:groups.map(name).join(' ∩ ')});
      return framesBySet.get(key);
    }
    for (const node of g.nodes) {
      const ids = new Set((node.members || [node]).map(frameFor));
      const frame = ids.size === 1 ? ids.values().next().value : undefined;
      if (!buckets.has(frame)) buckets.set(frame, {nodes:[], edges:[]});
      const bucket = buckets.get(frame);
      bucket.nodes.push(node);
      owner.set(node.id, bucket);
    }
    for (const edge of g.edges) {
      const bucket = owner.get(edge.a);
      if (bucket === owner.get(edge.b)) bucket.edges.push(edge);
    }
    const positions = new Map(), frames = [];
    const limit = Math.max(mobileLayout.matches?840:1120, Math.ceil(Math.sqrt(g.nodes.length))*280);
    // With several groups, grow rows outwards from the supply area. Order
    // neighbouring areas by the horizontal positions of their incoming links.
    if(buckets.size>=3&&g.edges.some(e=>owner.get(e.a)!==owner.get(e.b))){
      const pending=[...buckets.values()];
      for(const [frame,bucket] of buckets){
        bucket.frame=frame;
        bucket.cross=[];
      }
      for(const {a,b} of g.edges)if(owner.get(a)!==owner.get(b)){
        owner.get(a).cross.push({local:a,remote:b});
        owner.get(b).cross.push({local:b,remote:a});
      }
      let y=0;
      while(pending.length){
        let row=pending.filter(b=>b.cross.some(e=>positions.has(e.remote)));
        if(!row.length){
          const score=b=>(b.nodes.some(supplyNode)?g.edges.length+1:0)+b.cross.length;
          row=[pending.reduce((a,b)=>score(a)>=score(b)?a:b)];
        }
        const blocks=row.map(b=>{
          pending.splice(pending.indexOf(b),1);
          const links=b.cross.filter(e=>positions.has(e.remote));
          const local=equipmentPositions(b,layerGap,degree,new Set(links.map(e=>e.local)));
          const target=links.reduce((sum,e)=>sum+positions.get(e.remote).x,0)/(links.length||1);
          const xs=[...local.values()].map(p=>p.x);
          const left=Math.min(...xs);
          if(b.frame)frames.push({frame:b.frame,nodes:b.nodes});
          return {local,target,left,width:Math.max(...xs)-left+340};
        }).sort((a,b)=>a.target-b.target);
        let x=-blocks.reduce((sum,b)=>sum+b.width,0)/2, height=0;
        for(const block of blocks){
          for(const [id,p] of block.local){
            positions.set(id,{...p,x:x+170+p.x-block.left,y:y+p.y});
            height=Math.max(height,p.y);
          }
          x+=block.width;
        }
        y+=height+layerGap+92;
      }
      return {positions,frames};
    }
    let x=0, y=0, rowHeight=0;
    for (const [frame, bucket] of buckets) {
      const local = equipmentPositions(bucket,layerGap,degree);
      const xs = [...local.values()].map(p=>p.x);
      const left = Math.min(...xs), width = Math.max(...xs)-left+280;
      const height = Math.max(...[...local.values()].map(p=>p.y))+maxHeight(bucket,'abox')+128;
      if (x && x+width>limit) {y+=rowHeight; x=0; rowHeight=0;}
      for (const [id,p] of local) positions.set(id,{...p,x:x+p.x-left,y:y+p.y});
      if (frame) frames.push({frame, nodes:bucket.nodes});
      x+=width;
      rowHeight=Math.max(rowHeight,height);
    }
    return {positions,frames};
  }
  function clearFrames() {
    // Detach children first: removing a Cytoscape parent also removes its children.
    const frames = cy.nodes('.frame');
    if (!frames.length) return;
    frames.children().move({parent:null});
    frames.remove();
  }
  function drawFrames(frames) {
    for (const {frame,nodes} of frames) {
      cy.add({classes:'frame', selectable:false, grabbable:false,
        data:{id:frame.key, record:frame, caption:frame.caption}});
      cy.collection(nodes.map(n=>cy.getElementById(n.key)[0])).move({parent:frame.key});
    }
  }
  function elements(scope) {
    const g=inTopology()?{nodes:model.tbox.nodes,edges:connections}:model[scope];
    return g.nodes.map(n=>({data:{id:n.key,record:n,scope,image:nodeImage(n,scope),badge:""}})).concat(g.edges.map(e=>({data:{id:e.key,source:idKey(e.source.file,e.a),target:idKey(e.source.file,e.b),record:e,scope,relation:e.labels[0],caption:[e.id,...vals(e,'name')].filter(x=>x!==null&&x!=='').join(' · '),portA:vals(e,'port_a').join(', '),portB:vals(e,'port_b').join(', ')}})));
  }
  const edgeColor=e=>relationStyles[e.data('relation')]?.color || '#8296a3';
  const styles=[
    {selector:'node.frame',style:{shape:'round-rectangle',padding:27,'background-color':'#d6eee9','background-opacity':0.13,'border-style':'dashed','border-width':1.5,'border-color':'#89b5af',label:'data(caption)',color:'#216761','font-size':15,'font-weight':600,'text-margin-y':-7,'text-wrap':'ellipsis','text-max-width':228,'text-background-color':'#f9fbfc','text-background-opacity':1,'text-background-padding':3,events:'no'}},
    {selector:'node[scope]',style:{shape:'round-rectangle',width:e=>e.data('scope')==='abox'?190:230,height:e=>nodeLayout(e.data('record'),e.data('scope')).height,'background-color':'#fff','border-color':'#dce4eb','border-width':1.2,'background-image':'data(image)','background-fit':'contain','background-width':'100%','background-height':'100%','background-image-containment':'inside','overlay-opacity':0}},
    {selector:'edge',style:{'curve-style':'bezier','control-point-step-size':66,width:2,'line-color':edgeColor,'target-arrow-color':edgeColor,'target-arrow-shape':e=>e.data('record').directed?'triangle':'none','arrow-scale':0.8,'line-style':e=>relationStyles[e.data('relation')]?.dash?'dashed':'solid',label:'data(caption)','font-size':11,color:edgeColor,'text-background-color':'#f9fbfc','text-background-opacity':0.95,'text-background-padding':4,'text-background-shape':'round-rectangle','source-label':'data(portA)','target-label':'data(portB)','source-text-offset':20,'target-text-offset':20,'source-text-margin-x':e=>e.data('routePortX')||0,'target-text-margin-x':e=>e.data('routePortX')||0,'source-text-margin-y':e=>e.data('routePortY')??13,'target-text-margin-y':e=>e.data('routePortY')??13,'text-margin-x':e=>e.data('routeLabelX')||0,'text-margin-y':e=>e.data('routeLabelY')??-8,'overlay-opacity':0}},
    {selector:'edge[scope="tbox"][relation!="IS_A"]',style:{'font-size':14,'font-weight':600,color:'#435c70','text-background-padding':2}},
    {selector:'edge[relation="IS_A"]',style:{'curve-style':'round-taxi','taxi-direction':'horizontal','taxi-turn':'50%','taxi-radius':12,'taxi-turn-min-distance':18}},
    {selector:'edge.route-directed',style:{'curve-style':e=>e.data('routeDirectedStyle')||'round-taxi','source-endpoint':'outside-to-node','target-endpoint':'outside-to-node','taxi-direction':'vertical','taxi-radius':12}},
    {selector:'edge.route-straight',style:{'curve-style':'straight','source-endpoint':e=>e.data('routeSourceEndpoint')||'outside-to-node','target-endpoint':e=>e.data('routeTargetEndpoint')||'outside-to-node'}},
    {selector:'edge.route-orthogonal',style:{'curve-style':'round-segments','edge-distances':'endpoints','source-endpoint':e=>e.data('routeSourceEndpoint')||'outside-to-node','target-endpoint':e=>e.data('routeTargetEndpoint')||'outside-to-node','segment-weights':e=>(e.data('routeWeights')||[0.5]).map(n=>Number(n.toFixed(8))).join(' '),'segment-distances':e=>(e.data('routeDistances')||[0]).map(n=>Number(n.toFixed(8))).join(' '),'segment-radii':12}},
    {selector:'edge.route-arc',style:{'curve-style':'unbundled-bezier','edge-distances':'endpoints','source-endpoint':e=>e.data('routeSourceEndpoint')||'outside-to-node','target-endpoint':e=>e.data('routeTargetEndpoint')||'outside-to-node','control-point-distances':e=>e.data('routeCurveDistance')||26,'control-point-weights':0.5}},
    {selector:'edge.route-curve',style:{'curve-style':'unbundled-bezier','edge-distances':'endpoints','source-endpoint':e=>e.data('routeSourceEndpoint')||'outside-to-node','target-endpoint':e=>e.data('routeTargetEndpoint')||'outside-to-node','control-point-distances':e=>e.data('routeCurveDistance')||66,'control-point-weights':0.5,'loop-direction':e=>(e.data('routeLoopDirection')||30)+'deg'}},
    {selector:'edge.compact:unselected',style:{label:'','source-label':'','target-label':''}},
    {selector:'node:selected',style:{'border-color':'#188b7c','border-width':3}},
    {selector:'edge:selected',style:{width:4,'text-outline-color':'#fff','text-outline-width':2}},
    {selector:'.filtered',style:{display:'none'}},
    {selector:'.search-match',style:{'border-color':'#ce9c42','border-width':3}},
    {selector:'edge.search-match',style:{width:4}},
    {selector:'.search-dim',style:{opacity:0.18}}
  ];
  // Place labels in model coordinates so zooming does not change visibility.
  function placeConnectionLabels(graph,nodes,routes){
    const blocked=nodes.map(n=>({...n,width:n.width+10,height:n.height+10}));
    const visible=graph.edges().not('.filtered');
    const placements=[];
    for(const edge of visible){
      const mid=edge.midpoint();
      if(!mid||!Number.isFinite(mid.x))continue;
      const {points,kind}=routes.get(edge.id());
      const width=Array.from(edge.data('caption')).reduce((w,c)=>w+(/[A-Z]/.test(c)?11:9),10);
      const candidates=[{x:mid.x,y:mid.y-10},{x:mid.x,y:mid.y+10}];
      if(kind==='orthogonal'||kind==='straight')for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i];
        if(Math.abs(a.x-b.x)>=width)for(const t of [.5,.33,.67])
          candidates.push({x:a.x+(b.x-a.x)*t,y:a.y-10});
        if(Math.abs(a.y-b.y)>32)for(const t of [.25,.75])
          candidates.push({x:a.x,y:a.y+(b.y-a.y)*t});
      }
      const free=candidates.find(p=>!blocked.some(r=>
        2*Math.abs(p.x-r.x)<width+r.width&&2*Math.abs(p.y-r.y)<22+r.height));
      const chosen=free||candidates[0];
      if(free||connectionLabels==='all')blocked.push({...chosen,width,height:22});
      placements.push({edge,x:chosen.x-mid.x,y:chosen.y-mid.y,hide:!free&&connectionLabels==='auto'});
    }
    graph.batch(()=>{
      for(const {edge,x,y,hide} of placements){
        edge.data({routeLabelX:x,routeLabelY:y});
        edge.toggleClass('compact',hide);
      }
    });
  }
  function routeGraph(graph) {
    if(graph.data('view')==='type')return;
    const nodes=graph.nodes().not('.filtered,.frame').map(n=>({id:n.id(),...n.position(),width:n.outerWidth(),height:n.outerHeight()}));
    const edges=graph.edges().not('.filtered').map(e=>({id:e.id(),source:e.source().id(),target:e.target().id(),localSensor:e.source().data('sensorHost')===e.target().data('record').id,directed:e.data('record').directed}));
    const topology=graph.data('view')==='topology';
    const router=topology?EquipmentRouting.routeTypes:EquipmentRouting.routeEdges;
    const routes=router(nodes,edges,graph.data('layerGap'));
    graph.batch(()=>{graph.edges().not('.filtered').forEach(e=>{const route=routes.get(e.id());e.data({routeDirectedStyle:route.directedStyle||'round-taxi',routeWeights:route.weights||[0.5],routeDistances:route.distances||[0],routeCurveDistance:route.curveDistance||66,routeLoopDirection:route.loopDirection||30,routeSourceEndpoint:route.sourceEndpoint||'outside-to-node',routeTargetEndpoint:route.targetEndpoint||'outside-to-node',routeLabelX:route.labelX||0,routeLabelY:route.labelY??-8,routePortX:route.portX||0,routePortY:route.portY??13});e.removeClass('route-straight route-orthogonal route-arc route-curve route-directed').addClass('route-'+route.kind);});});
    if(topology&&connectionLabels!=='selected'&&graph.container())placeConnectionLabels(graph,nodes,routes);
  }
  function mountGraph() {
    if(cy){graphs.set(cy.data('view'),cy);cy.unmount();}
    if(!model.graph_available)return;
    const scope=tab==='type'?'tbox':'abox';
    $('#graph-empty').hidden=model[scope].nodes.length>0;$('#graph-empty').textContent=tab==='type'?'当前模型没有类型节点。':'当前模型没有设备节点。';
    const view=inTopology()?'topology':tab;
    const cached=graphs.has(view);
    if(cached){cy=graphs.get(view);cy.mount($('#cy'));}
    else {
      cy=cytoscape({container:$('#cy'),elements:elements(scope),style:styles,layout:{name:'preset'},minZoom:0.06,maxZoom:2.5,boxSelectionEnabled:false});
      cy.data('view',view);graphs.set(view,cy);
      const graph=cy;let routingFrame=null;
      graph.on('position','node[scope]',()=>{if(routingFrame!==null)return;routingFrame=requestAnimationFrame(()=>{routingFrame=null;if(!graph.destroyed())routeGraph(graph);});});
      graph.on('layoutstop',()=>routeGraph(graph));
      cy.on('dbltap','node',event=>{
        const id=event.target.data('record').id;
        if(event.target.data('record').members){expandGroup(event.target.data('record'));closeDrawers();return;}
        if(scope==='abox'){if(!focusOn(id,1))return;}
        else if(view==='topology')typeFocus=typeFocus===id?null:id;
        else if(folded.type.has(id))folded.type.delete(id);
        else if(trees.type.children.get(id).length)folded.type.add(id);
        closeDrawers();filterGraph();search();
      });
      cy.on('tap','node',event=>{showObject(event.target.data('record'),scope);if(innerWidth<=1250)openDrawer('#details','details-open',$('#show-details'));});
      cy.on('tap','edge',event=>{showObject(event.target.data('record'),scope,true);if(innerWidth<=1250)openDrawer('#details','details-open',$('#show-details'));});
    }
    filterGraph(cached && tab==='type');
    const current=selected[tab]&&cy.getElementById(selected[tab]);if(current?.length)showObject(current.data('record'),scope,current.isEdge());
  }
  function fit() {if(cy && !$('#graph-panel').hidden && cy.elements().not('.filtered').length){cy.fit(cy.elements().not('.filtered'),Math.min(55,cy.width()*0.08));if(cy.zoom()>1)cy.zoom({level:1,renderedPosition:{x:cy.width()/2,y:cy.height()/2}});}}
  function resetGroups(){
    grouping.clear();
    for (const expanded of expandedGroups.values()) expanded.clear();
  }
  function expandGroup(group){
    expandedGroups.get(group.kind).add(group.key);
    selected.equipment=group.members[0].key;
    filterGraph();
    showObject(group.members[0],'abox');search();
  }
  function closePopup(restoreFocus = false) {
    if (!popupTrigger) return;
    const trigger = popupTrigger;
    popupTrigger = null;
    $('#' + trigger.dataset.popup).hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger.focus();
  }

  function updateGraph() {
    filterGraph();
    search();
  }

  function changeAggregation(kind, enabled) {
    if (kind === '总成') {
      if (enabled) {
        assemblyBaseline = folded.equipment;
        folded.equipment = new Set(branches('equipment'));
      } else {
        folded.equipment = assemblyBaseline;
        assemblyBaseline = null;
      }
    } else if (enabled) {
      grouping.add(kind);
      if (!EquipmentAggregation.groups(visibleGraph(), kind).length) {
        toast('当前可见拓扑中无符合条件的' + kind + '组');
      }
    } else {
      grouping.delete(kind);
      expandedGroups.get(kind).clear();
    }
    updateGraph();
  }

  function renderViewTools() {
    const equipment = model.graph_available && tab === 'equipment';
    $('#group-choice').hidden = !equipment || groupTypes.length < 2;
    $('#toggle-groups').hidden = !equipment || !groupTypes.length;
    $('#toggle-groups').textContent = showGroups ? '隐藏分组' : '显示分组';
    $('#equipment-tools').hidden = !equipment;
    $('#type-tools').hidden = !model.graph_available || tab !== 'type';
    $('#type-tree').setAttribute('aria-pressed',String(!topologyMode));
    $('#type-topology').setAttribute('aria-pressed',String(topologyMode));
    $('#depth-tools').hidden=topologyMode;
    $('#connection-tools').hidden=$('#type-focus').hidden=!topologyMode;
    $('#connection-trigger').textContent=connectionFilter.size===connectionCounts.size?'关系':'关系 '+connectionFilter.size;
    $('#reset-tools').hidden = !equipment;
    $('#relation-trigger').disabled = !relationTypes.length;
    const relation = activeRelations.values().next().value;
    const relationLabel = !relationTypes.length ? '无' : allRelations() ? '全部' :
      activeRelations.size === 1 ? relationStyles[relation].name : '已选 ' + activeRelations.size + ' 类';
    const relationTrigger = $('#relation-trigger');
    relationTrigger.querySelector('.wide-tool-label').textContent = '关系：' + relationLabel;
    relationTrigger.title = '关系：' + relationLabel;
    relationTrigger.setAttribute('aria-label', relationTrigger.title);
    relationTrigger.classList.toggle('filtered-relations', !allRelations());
    const modes = ['并联', '串联'].filter(kind => grouping.has(kind));
    if (assemblyBaseline !== null) modes.push('总成');
    const aggregationTrigger = $('#aggregation-trigger');
    const aggregationLabel = '聚合：' + (modes.length ? modes.map(kind => kind + '聚合').join(' + ') : '不聚合');
    aggregationTrigger.querySelector('.wide-tool-label').textContent = modes.length > 1 ? '聚合：已选 ' + modes.length + ' 项' : aggregationLabel;
    aggregationTrigger.title = aggregationLabel;
    aggregationTrigger.setAttribute('aria-label', aggregationLabel);
    aggregationTrigger.classList.toggle('active-aggregation', Boolean(modes.length));
    const hasAssemblies = branches('equipment').length > 0;
    for (const checkbox of all('[name="aggregation"]')) {
      checkbox.checked = modes.includes(checkbox.value);
      checkbox.disabled = focusId !== null || (checkbox.value === '总成' && !hasAssemblies);
    }
    $('#aggregation-note').hidden = focusId === null;
    $('#aggregation-note').textContent = focusId === null ? '' : '先退出聚焦';
    const typeAtDefault = folded.type.size === defaultTypeFolds.size && [...defaultTypeFolds].every(id => folded.type.has(id));
    const typeDepth = typeAtDefault ? '仅前两级' : folded.type.size ? '自定义' : '全部展开';
    $('#depth-trigger').textContent = '树深度：' + typeDepth + ' ▾';
    $('#default-depth').disabled = typeAtDefault;
    $('#expand-types').disabled = !folded.type.size;
  }

  function focusTarget(item) {
    return item && !item.members && item.a === undefined ? item.id : focusId;
  }

  function renderFocusMenu(item) {
    const trigger = $('#focus-trigger');
    const target = focusTarget(item);
    const label = focusId === null ? '聚焦：不聚焦' : '聚焦：' + hops + ' 跳';
    trigger.querySelector('.wide-tool-label').textContent = label;
    trigger.title = focusId === null ? label : label + ' · ' + focusId;
    trigger.setAttribute('aria-label', trigger.title);
    trigger.classList.toggle('active-focus', focusId !== null);
    $('#focus-target').textContent = grouping.size ? '先取消并联和串联聚合' : target === null ? '请先选中设备' : '以 ' + target + ' 为起点';
    for (const radio of all('[name="focus"]')) {
      const distance = Number(radio.value);
      radio.checked = distance === (focusId === null ? 0 : hops);
      radio.disabled = distance > 0 && (target === null || grouping.size > 0);
    }
  }

  function renderObjectTools(item) {
    if(inTopology()){
      $('#type-focus').textContent=typeFocus===null?'聚焦':'退出聚焦';
      $('#type-focus').disabled=typeFocus===null && (!item || item.a!==undefined);
      $('#type-focus').title=typeFocus===null?'查看所选类型的一跳关系':'退出聚焦 · '+typeFocus;
    }
    const bar = $('#object-tools');
    const activeAction = bar.contains(document.activeElement) ? document.activeElement.dataset.action : null;
    bar.replaceChildren();
    function action(key, text, run, disabled = false) {
      const button = make('button', '', text);
      button.dataset.action = key;
      button.disabled = disabled;
      button.onclick = run;
      bar.append(button);
      if (key === activeAction && !disabled) button.focus();
    }
    if (item?.members) {
      action('expand-group', '展开本组', () => {closeDrawers();expandGroup(item);});
    } else if (tab === 'equipment' && item && item.a === undefined) {
      const id = item.id;
      if (trees[tab].children.get(id)?.length && activeRelations.has('CONTAINS')) {
        const closed = folded[tab].has(id);
        action('branch', closed ? '展开部件' : '收起部件', () => {
          if (closed) folded[tab].delete(id); else folded[tab].add(id);
          updateGraph();
        });
      }
    }
    bar.hidden = !bar.childElementCount;
  }

  function projectGroups(g){
    cy.elements('.projection').remove();
    if (!grouping.size) return g;
    const expanded = new Set([...expandedGroups.values()].flatMap(keys => [...keys]));
    const view=EquipmentAggregation.project(g,grouping,expanded,t=>name(nodeMaps.tbox.get(t)??{id:t,properties:[]}));
    const keys=new Map(view.nodes.map(n=>[n.id,n.key]));
    const additions=[];
    for(const n of view.nodes)if(n.members){
      additions.push({classes:'projection',data:{id:n.key,record:n,scope:'abox',image:nodeImage(n,'abox'),badge:''}});
    }
    for(const e of view.edges)if(e.links){
      additions.push({classes:'projection',data:{id:e.key,record:e,scope:'abox',source:keys.get(e.a),target:keys.get(e.b),
        relation:e.labels[0],caption:e.links.length+' 条',portA:'',portB:''}});
    }
    cy.add(additions);
    return view;
  }
  function filterGraph(keepPositions=false){
    if(!cy)return;
    clearFrames();
    const g=tab==='equipment'?projectGroups(visibleGraph()):visibleGraph();
    const degree=new Map();
    for(const {a,b} of g.edges)for(const id of [a,b])degree.set(id,(degree.get(id)||0)+1);
    // Side-mounted sensors have their own clearance and need no vertical lanes.
    const lanes=new Map(degree);
    for(const e of g.edges)if(e.directed&&e.labels?.[0]==='DETECTION'&&degree.get(e.a)===1)
      lanes.set(e.b,lanes.get(e.b)-1);
    const layerGap=tab==='equipment'?maxHeight(g,'abox')+Math.min(150,80+6*Math.max(0,...lanes.values())):0;
    const topology=inTopology()&&!keepPositions ? EquipmentLayout.typeTopology(g,maxHeight(g,'tbox')) : null;
    if(!keepPositions)cy.data('layerGap',topology?.layerGap??layerGap);
    const grouped = tab==='equipment' && showGroups && groupTypes.length ? groupedLayout(g,layerGap,degree) : null;
    const pos = keepPositions ? null : topology?.positions || grouped?.positions || (
      tab==='type'?typePositions(g):equipmentPositions(g,layerGap,degree));
    const keys=new Set([...g.nodes,...g.edges].map(r=>r.key));
    cy.batch(()=>{
      cy.elements().forEach(e=>e.toggleClass('filtered',!keys.has(e.id())));
      cy.nodes().not('.filtered').forEach(n=>{
        const id=n.data('record').id;
        if(pos){
          n.data('sensorHost',pos.get(id).host??null);
          n.position('x',pos.get(id).x);n.position('y',pos.get(id).y);
        }
        const record=n.data('record');
        const count=trees[tab].children.get(id)?.length||0;
        const closed=folded[tab].has(id);
        n.removeClass('assembly open parallel series subtypes');
        let badge='';
        if(record.members){
          n.addClass(record.kind==='串联'?'series':'parallel');
          badge=record.kind+' '+record.members.length;
        }else if(count&&tab==='equipment'){
          n.addClass('assembly');
          if(!closed)n.addClass('open');
          badge='总成 '+count;
        }else if(count&&closed&&!inTopology()){
          n.addClass('subtypes');
          badge='子类 '+count;
        }
        const kind=Object.keys(badgeColors).find(k=>n.hasClass(k)&&!(k==='assembly'&&n.hasClass('open')))||'';
        if(n.data('badge')!==badge||n.data('badgeKind')!==kind){
          n.data({badge,badgeKind:kind,image:nodeImage(record,n.data('scope'),badge,kind)});
        }
      });
      cy.edges().toggleClass('compact',inTopology()?connectionLabels==='selected':g.edges.length>8);
    });
    const scope=tab==='type'?'tbox':'abox';
    if (grouped) drawFrames(grouped.frames);
    const projected=g.nodes.find(n=>n.members?.some(m=>m.key===selected[tab])||(n.members&&n.key===selected[tab]));
    if(projected)showObject(projected,scope);
    else if(!keys.has(selected[tab])&&g.nodes.length)showObject(g.nodes.find(n=>tab==='equipment'&&n.id===focusId)||g.nodes[0],scope);
    if (!g.nodes.length) {
      selected[tab] = null;
      resetDetails(tab === 'type' ? '类型详情' : '设备详情', '当前视图没有可见对象', '', '◇');
    }
    renderViewTools();
    const item = cy.getElementById(selected[tab] || '').data('record');
    renderObjectTools(item);
    renderFocusMenu(item);
    $('#graph-empty').hidden=!!g.nodes.length;
    $('#graph-empty').textContent=inTopology()?'没有声明端点组合，可在“关系”中显示未连接类型':'当前视图没有可见节点';
    cy.resize();routeGraph(cy);if(!keepPositions)fit();
    const relations=new Set(cy.edges().not('.filtered').map(e=>e.data('relation')));$('#legend').replaceChildren();
    for(const rel of Object.keys(relationStyles))if(relations.has(rel)){const st=relationStyles[rel],span=make('span'),line=make('i',st.dash?'dashed':'');line.style.setProperty('--line',st.color);span.append(line,document.createTextNode(inTopology()?connectionName(rel):st.name));$('#legend').append(span);}
    $('#legend').hidden=!relations.size;
    $('#graph-hint').textContent=`${g.nodes.length} 个${tab==='type'?'类型':g.nodes.some(n=>n.members)?'节点':'设备'} · ${cy.edges().not('.filtered').length} 条${inTopology()?'声明关系':tab==='type'?'继承':'关系'}`;
    if (tab === 'equipment' && focusId !== null && g.nodes.length === 1) $('#graph-hint').textContent += ' · 所选关系下无邻居';
  }
  function setupRelationMenu() {
    function option(text, count, relation) {
      const label = make('label');
      const input = make('input');
      input.type = 'checkbox';
      if (relation) input.dataset.relation = relation;
      label.append(input, make('span', '', text), make('small', '', count));
      $('#relation-options').append(label);
      return input;
    }
    const selectAll = option('全部关系', model.abox.edges.length);
    const choices = relationTypes.map(relation => option(relationStyles[relation].name, relationCounts.get(relation), relation));
    function updateDraft() {
      const count = choices.filter(input => input.checked).length;
      selectAll.checked = count === choices.length;
      selectAll.indeterminate = count > 0 && count < choices.length;
      $('#apply-relations').disabled = count === 0;
      $('#relation-empty').hidden = count !== 0;
    }
    selectAll.onchange = () => {
      for (const input of choices) input.checked = selectAll.checked;
      updateDraft();
    };
    for (const input of choices) input.onchange = updateDraft;
    $('#cancel-relations').onclick = () => closePopup(true);
    $('#apply-relations').onclick = () => {
      const next = new Set(choices.filter(input => input.checked).map(input => input.dataset.relation));
      closePopup(true);
      if (!next.size || (next.size === activeRelations.size && [...next].every(relation => activeRelations.has(relation)))) return;
      if (grouping.size) toast('已更新关系，串并联聚合已取消');
      resetGroups();
      activeRelations = next;
      updateGraph();
    };
    return () => {
      for (const input of choices) input.checked = activeRelations.has(input.dataset.relation);
      updateDraft();
    };
  }

  function search(recenter = true) {
    const q=$('#search').value.trim().toLowerCase(),message=$('#search-result');
    if(tab==='bindings'){
      message.hidden=true;
      bindingQuery=$('#search').value;
      renderBindings(q);
      return;
    }
    if(tab==='rules'){
      let matches=0;all('.rule-card').forEach(c=>{const hit=!q||c.dataset.search?.includes(q);c.classList.toggle('no-match',!hit);if(hit)matches++;});message.hidden=!q;message.textContent=q?`找到 ${matches} 个规则分组`:'';return;
    }
    if(!cy || !model.graph_available){message.hidden=true;return;}
    cy.elements().removeClass('search-match search-dim');all('.list-row').forEach(b=>b.classList.remove('search-hit'));
    if(!q){message.hidden=true;return;}
    const hit=e=>{const r=e.data('record');return [r.id,name(r),r.labels.join(' '),inTopology()&&e.isEdge()?connectionName(r.id):''].some(v=>String(v||'').toLowerCase().includes(q));};
    const matches=cy.elements().not('.filtered,.frame').filter(hit);
    const hidden=cy.elements('.filtered').filter(hit).length;
    message.hidden=false;message.textContent=`当前视图找到 ${matches.length} 个对象`;
    if (hidden) {
      const hint = inTopology() ? '可重置关系筛选或从列表定位' : tab === 'type' ? '可展开类型树或从列表定位' :
        focusId !== null ? '可退出聚焦扩大范围' :
        !allRelations() || grouping.size ? '可恢复默认视图扩大范围，折叠设备可从列表定位' : '折叠设备可从列表定位';
      message.textContent += ` · 另有 ${hidden} 个已隐藏，${hint}`;
    }
    if(matches.length){
      // Compound parents pass their opacity on to every child, including hits.
      cy.elements().not('.filtered,.frame').addClass('search-dim');
      matches.removeClass('search-dim').addClass('search-match');
      matches.connectedNodes().removeClass('search-dim');
      const nodes=matches.nodes();
      if(nodes.length&&recenter){
        cy.resize(); // The result banner changes the canvas height.
        cy.stop(true).animate({center:{eles:nodes},duration:180});
      }
    }
    all('.list-row').forEach(b=>b.classList.toggle('search-hit',b.dataset.search.includes(q)));
  }
  function switchTab(next) {
    const bindings = next === 'bindings', graph = next === 'equipment' || next === 'type';
    if (bindings) $('#search').value = bindingQuery;
    else if (tab === 'bindings') $('#search').value = '';
    document.body.classList.toggle('bindings-view',bindings);
    $('#bindings-panel').hidden = $('#binding-tools').hidden = !bindings;
    closePopup();tab=next;closeDrawers();document.body.classList.toggle('rules-view',next==='rules');
    all('[data-tab]').forEach(b=>{const active=b.dataset.tab===next;b.classList.toggle('active',active);b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;});
    $('#graph-panel').hidden = !graph;
    $('#rules-panel').hidden = next !== 'rules';
    if (graph) $('#graph-panel').setAttribute('aria-labelledby',next+'-tab');
    $('#review-bar').hidden=graph&&!model.graph_available;
    renderViewTools();
    renderFocusMenu();
    $('#export-png').disabled=!graph||!model.graph_available;
    const searchLabel = {equipment: '搜索设备、关系名称或 ID', type: inTopology()?'搜索类型、关系名称或 ID':'搜索类型名称或 ID', rules: '搜索规则 ID 或原文', bindings: '搜索设备、变量、外部变量标识或检测连接设备'}[next];
    $('#search').placeholder = searchLabel;
    $('#search').setAttribute('aria-label', searchLabel);
    renderLists();
    if (bindings) { cy?.unmount(); search(); return; }
    if(next==='rules'){if(cy)cy.unmount();const first=model.rules.groups[0];if(first)showRule(first);else resetDetails('规则视图','无可视化规则','','ƒ');}
    else mountGraph();search();
  }
  function validationDialog() {
    const pane=$('#validation-content');pane.replaceChildren();
    const report=model.validation;pane.append(make('p','dialog-note',`模型版本：${versionLabel} · 技能版本：${report.skill_version||"未知"} · 总体状态：${report.status}`));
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
      for(const rel of Object.keys(relationStyles))if(visible.has(rel)){const st=inTopology()?{...relationStyles[rel],name:connectionName(rel)}:relationStyles[rel],width=ctx.measureText(st.name).width+52*scale;if(x+width>canvas.width-pad&&x>pad){x=pad;row++;}items.push({st,x,row});x+=width;}
      const extra=items.length?(row+1)*spacing+pad:0;canvas.height=image.naturalHeight+extra;ctx.fillStyle='#f9fbfc';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0);
      ctx.font=`${11*scale}px -apple-system, PingFang SC, sans-serif`;ctx.textBaseline='middle';
      for(const {st,x,row}of items){const y=image.naturalHeight+pad+row*spacing;ctx.strokeStyle=st.color;ctx.lineWidth=2*scale;ctx.setLineDash(st.dash?[5*scale,4*scale]:[]);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+22*scale,y);ctx.stroke();ctx.fillStyle='#6d8392';ctx.fillText(st.name,x+29*scale,y);}
      return await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('无法编码 PNG。')),'image/png'));
    }finally{URL.revokeObjectURL(url);}
  }
  async function exportPNG() {
    if(!cy || $('#graph-panel').hidden)return;
    const button=$('#export-png');button.disabled=true;
    try {
      // Ensure node SVG icons have loaded before the canvas export.
      await Promise.all(cy.nodes('[scope]').map(n=>new Promise(resolve=>{const im=new Image();im.onload=resolve;im.onerror=resolve;im.src=n.data('image');})));
      await new Promise(requestAnimationFrame);
      const image=await cy.png({output:'blob-promise',bg:'#f9fbfc',scale:2,full:false});
      const blob=await withLegend(image);
      const url=URL.createObjectURL(blob),a=make('a');a.href=url;a.download=(model.model.name+'-'+versionLabel+'-'+(inTopology()?'类型关系拓扑':tab==='type'?'类型视图':'设备视图')).replace(/[\\/:*?"<>|]/g,'_')+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){toast('PNG 导出失败：'+e.message);}finally{button.disabled=$('#graph-panel').hidden||!model.graph_available;}
  }
  const versionLabel=model.validation.model_version?'v'+model.validation.model_version:'未标版本';
  $('#model-version').textContent=versionLabel;
  $('#model-name').textContent=model.model.name;
  document.title=model.model.name+' '+versionLabel+' · 设备本体模型';
  $('#model-files').textContent=model.model.directory+' / '+model.model.files.map(f=>f.name).join(' + ');
  const status={passed:'校验通过',failed:'校验失败',incomplete:'校验未完成'};
  $('#validation-status').textContent='◷ '+status[model.validation.status];$('#validation-status').classList.add(model.validation.status);
  $('#validation-status').onclick=validationDialog;$('#close-validation').onclick=()=>$('#validation-dialog').close();
  for(const [key,value]of Object.entries(model.counts))$('#total-'+key).textContent=value===null?'—':value;
  $('#equipment-count').textContent=model.counts.equipment??'—';$('#type-count').textContent=model.counts.types??'—';
  all('[data-tab]').forEach(b=>{b.onclick=()=>switchTab(b.dataset.tab);b.onkeydown=e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();const tabs=all('[data-tab]'),i=tabs.indexOf(b);const index=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:tabs.length-1))%tabs.length;switchTab(tabs[index].dataset.tab);tabs[index].focus();}};});
  $('#binding-type').onchange = $('#binding-role').onchange = $('#binding-detection').onchange = () => search();
  $('#search').oninput=()=>search();$('#search').onkeydown=e=>{if(e.key==='Escape'){$('#search').value='';search();}};
  $('#show-navigation').onclick=()=>openDrawer('#navigation','nav-open',$('#show-navigation'));
  $('#show-details').onclick=()=>openDrawer('#details','details-open',$('#show-details'));
  all('.drawer-close,.scrim').forEach(e=>e.onclick=closeDrawers);
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape' && popupTrigger){e.preventDefault();closePopup(true);return;}
    if(e.key==='Escape')closeDrawers();
    const drawer=document.querySelector('.drawer-open');
    if(e.key==='Tab'&&drawer){const focusable=Array.from(drawer.querySelectorAll('button:not([disabled]),input:not([disabled])'));const first=focusable[0],last=focusable[focusable.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}
  });
  $('#fit-small').onclick=fit;
  groupSelect.onchange=()=>{closePopup(true);showGroups=true;updateGraph();};
  $('#toggle-groups').onclick=()=>{closePopup(true);showGroups=!showGroups;updateGraph();};
  $('#relayout').onclick=()=>{closePopup(true);updateGraph();};
  $('#zoom-in').onclick=()=>{if(cy)cy.zoom({level:Math.min(cy.maxZoom(),cy.zoom()*1.2),renderedPosition:{x:cy.width()/2,y:cy.height()/2}});};
  $('#zoom-out').onclick=()=>{if(cy)cy.zoom({level:Math.max(cy.minZoom(),cy.zoom()/1.2),renderedPosition:{x:cy.width()/2,y:cy.height()/2}});};
  $('#export-png').onclick=()=>{closePopup(true);exportPNG();};
  $('#type-tree').onclick=()=>switchTypeMode(false);
  $('#type-topology').onclick=()=>switchTypeMode(true);
  function switchTypeMode(next){
    if(next===topologyMode)return;
    topologyMode=next;
    switchTab('type');
  }
  $('#type-focus').onclick=()=>{
    typeFocus=typeFocus===null?cy.getElementById(selected.type).data('record').id:null;
    updateGraph();
  };
  function connectionDraft(reset=false){
    const box=$('#connection-options');
    box.replaceChildren();
    for(const id of Object.keys(declarations)){
      const row=make('label'),input=make('input'),count=connectionCounts.get(id);
      input.type='checkbox';
      input.value=id;
      input.disabled=!count;
      input.checked=!!count&&(reset||connectionFilter.has(id));
      const title=connectionName(id);
      row.append(input,make('span','',title===id?id:title+' · '+id),make('small','',count||'未限定端点'));
      box.append(row);
    }
    if(!box.children.length)box.append(make('small','','未声明关系'));
    $('#connection-labels').value=reset?'auto':connectionLabels;
    $('#isolated-types').checked=!reset&&showIsolated;
  }
  $('#all-connections').onclick=()=>connectionDraft(true);
  $('#apply-connections').onclick=()=>{
    const choices=all('#connection-options input:checked');
    if(connectionCounts.size&&!choices.length){toast('请至少选择一种关系');return;}
    connectionFilter=new Set(choices.map(input=>input.value));
    connectionLabels=$('#connection-labels').value;
    showIsolated=$('#isolated-types').checked;
    typeFocus=null;
    closePopup(true);
    updateGraph();
  };
  const resetRelationDraft = setupRelationMenu();
  for (const trigger of all('[data-popup]')) trigger.onclick = () => {
    const wasOpen = trigger === popupTrigger;
    closePopup();
    if (wasOpen) return;
    if (trigger.id === 'connection-trigger') connectionDraft();
    if (trigger.id === 'relation-trigger') resetRelationDraft();
    popupTrigger = trigger;
    trigger.setAttribute('aria-expanded', 'true');
    const panel = $('#' + trigger.dataset.popup);
    panel.hidden = false;
    panel.querySelector('input:checked:not([disabled]), button:not([disabled])')?.focus();
  };
  document.addEventListener('click', event => {
    if (popupTrigger && !popupTrigger.parentElement.contains(event.target)) closePopup();
  });
  document.addEventListener('focusin', event => {
    if (popupTrigger && !popupTrigger.parentElement.contains(event.target)) closePopup();
  });
  for (const checkbox of all('[name="aggregation"]')) {
    checkbox.onchange = () => changeAggregation(checkbox.value, checkbox.checked);
  }
  function viewCommand(id, action) {
    $(id).onclick = () => {
      closePopup(true);
      action();
      updateGraph();
    };
  }
  viewCommand('#default-depth', () => {folded.type = new Set(defaultTypeFolds);});
  viewCommand('#expand-types', () => folded.type.clear());
  function restoreDefaultView() {
    closePopup(true);
    activeRelations = new Set(relationTypes);
    showGroups = true;
    groupSelect.selectedIndex = 0;
    folded.equipment = defaultFolds();
    assemblyBaseline = null;
    resetGroups();
    focusId = previousFolds = null;
    filterGraph();
    search(false);
  }
  $('#reset-view').onclick = restoreDefaultView;
  $('#reset-view-compact').onclick = restoreDefaultView;
  for (const radio of all('[name="focus"]')) radio.onclick = () => {
    const distance = Number(radio.value);
    if (distance) {
      const item = cy.getElementById(selected.equipment || '').data('record');
      const target = focusTarget(item);
      if (target === null || !focusOn(target, distance)) return;
    } else if (focusId !== null) {
      folded.equipment = previousFolds;
      focusId = previousFolds = null;
    }
    closePopup(true);
    updateGraph();
  };
  mobileLayout.addEventListener('change',()=>{
    if(cy&&tab==='equipment'&&showGroups&&groupTypes.length)updateGraph();
  });
  new ResizeObserver(()=>{
    if(!cy||$('#graph-panel').hidden)return;
    cy.resize();
    fit();
  }).observe($('#graph-panel'));
  window.addEventListener('resize',()=>{closeDrawers();closePopup();});
  renderRules();
  if(!model.graph_available){document.body.classList.add('graph-unavailable');$('#cy').hidden=true;$('#graph-empty').hidden=false;$('#graph-empty').textContent='模型文件缺失、无法解析或存在结构错误，未构造部分拓扑。请点击模型名称旁的校验状态查看诊断。';$('#graph-hint').hidden=true;$('#legend').hidden=true;$('.graph-tools').hidden=true;}
  else if(!model.abox.nodes.length){$('#graph-empty').hidden=false;$('#graph-empty').textContent='当前模型没有设备节点。';}
  switchTab('equipment');
})();
