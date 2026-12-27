// Run after generating all bundled examples. See tests/README.md.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const {chromium} = require(process.argv[2] || 'playwright-core');

async function verify(p) {
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  const btn=text=>p.getByRole('button',{name:text,exact:true}).click({timeout:3000});
  const select=id=>p.locator('.list-row:not([disabled]) .identifier').getByText(id,{exact:true}).click({timeout:3000});
  async function check(n,e){
   const actual=await p.innerText('#graph-hint');console.log(actual);
   assert.deepEqual(actual.match(/\d+/g).map(Number),[n,e]);
  }
  const filter=async (...relations)=>{
    await p.click('#relation-trigger');
    const all=p.locator('#relation-options input').first();
    if(relations[0]==='all'){
      if(!(await all.isChecked()))await all.click();
    }else{
      for(const input of await p.locator('input[data-relation]').all()){
        await input.setChecked(relations.includes(await input.getAttribute('data-relation')));
      }
    }
    await p.click('#apply-relations');
  };
  const group=async (value, checked=true)=>{
    await p.click('#aggregation-trigger');
    await p.locator('[name="aggregation"][value="'+value+'"]').setChecked(checked);
    await p.keyboard.press('Escape');
  };
  const focus=async distance=>{
    await p.click('#focus-trigger');
    await p.locator('[name="focus"][value="'+distance+'"]').click();
  };
  const depth=async text=>{
    await p.click('#depth-trigger');
    await btn(text);
  };
  // Current three-space model. Keep the older 36-node fixture independent.
  if(process.env.THREE_SPACE_HTML){
    await p.goto(pathToFileURL(path.resolve(process.env.THREE_SPACE_HTML)).href);
    for(const grouped of [true,false]){
      await check(55,68);
      const summary=await p.evaluate(()=>{
        const cy=document.querySelector('#cy')._cyreg.cy;
        const nodes=cy.nodes().not('.frame,.filtered');
        const pos=id=>nodes.find(n=>n.data('record').id===id).position();
        return {
          roots:nodes.filter(n=>n.position('y')===0).map(n=>n.data('record').id).sort(),
          sensors:nodes.filter(n=>n.data('sensorHost')!=null).length,
          driven:[1,2,3].every(i=>pos('M'+i).y<pos('P'+i).y),
          overlap:nodes.some(n=>nodes.some(m=>n!==m&&
            Math.abs(n.position('x')-m.position('x'))<(n.outerWidth()+m.outerWidth())/2&&
            Math.abs(n.position('y')-m.position('y'))<(n.outerHeight()+m.outerHeight())/2))
        };
      });
      assert.deepEqual(summary,{roots:['PLC','POWER'],sensors:21,driven:true,overlap:false});
      if(grouped){await btn('更多画布操作');await btn('隐藏分组');}
    }
  }
  // Optional integration fixture for the external Three Gorges model.
  if(process.env.HOIST_EXAMPLE_HTML){
    await p.goto(pathToFileURL(path.resolve(process.env.HOIST_EXAMPLE_HTML)).href);
    await check(36,34);
    await group('并联');await check(31,24);
    await group('并联',false);await check(36,34);
    await filter('FLUID');
    await check(14,18);
    await group('并联');await check(9,8);
    assert.equal(await p.innerText('#object-id'),'并联 6');
    assert.ok((await p.innerText('#object-properties')).includes('cv6'));
    await btn('展开本组');await check(14,18);
    await p.click('#type-tab');
    await check(15,14);
    await select('Valve');
    assert.equal(await p.locator('#object-tools button').count(),0);
    assert.match(await p.innerText('#relation-groups h5'),/^关联设备/);
    await check(15,14);
    await depth('全部展开');await check(34,33);
    await depth('仅前两级');await check(15,14);
    await p.click('#equipment-tab');
    await filter('MECHANICAL');await check(6,3);
    await filter('ELECTRICAL');await check(14,13);
    await filter('CONTAINS');
    assert.equal(await p.innerText('#legend'),'物理组成');
    await filter('all');await check(36,34);
    await group('总成');await check(36,34);
    await select('prot');await btn('展开部件');await check(41,39);await btn('收起部件');await check(36,34);
    await select('P1');await focus(1);await check(3,2);
    await focus(2);await check(5,5);
    await focus(0);await check(36,34);
    await p.setViewportSize({width:390,height:844});await filter('FLUID');await check(14,18);
    await group('并联');await check(9,8);
  }
  await p.setViewportSize({width:1700,height:980});
  const open=dir=>p.goto(pathToFileURL(path.resolve(__dirname,'../assets/examples',dir,'visualization/topology.html')).href);
  async function checkCylinder(){
    const paths=await p.evaluate(()=>{
      const cy=document.querySelector('#cy')._cyreg.cy;
      return ['R009','R010','R013'].map(id=>{
        const e=cy.edges().find(edge=>edge.data('record').id===id);
        const points=[e.sourceEndpoint(),...(e.segmentPoints()||[]),e.targetEndpoint()];
        return e.source().data('record').id==='C01'?points:points.reverse();
      });
    });
    for(let i=0;i<paths.length;i++)for(let j=i+1;j<paths.length;j++){
      const a=paths[i],b=paths[j];
      assert.ok(a[0].x<b[0].x,'Cylinder ports must read R009, R010, R013 from left to right');
      for(let k=1;k<a.length;k++)for(let m=1;m<b.length;m++){
        const [h,u,v,w]=Math.abs(a[k].y-a[k-1].y)<0.01?
          [a[k-1],a[k],b[m-1],b[m]]:[b[m-1],b[m],a[k-1],a[k]];
        assert.ok((h.x-v.x)*(u.x-v.x)>=-0.01||(v.y-h.y)*(w.y-h.y)>=-0.01,
          'Valve lines and detection line must not cross');
      }
    }
  }
  const stacked=()=>p.evaluate(()=>{
    const cy=document.querySelector('#cy')._cyreg.cy;
    const y=id=>cy.nodes().find(n=>n.data('record')?.id===id).position('y');
    return y('S01')>y('M01');
  });
  for(const [width,height] of [[1366,1200],[1920,1080],[2560,1440],[3440,1440],[390,844]]){
    await p.setViewportSize({width,height});
    await open('hydraulic-hoist');
    assert.equal(await stacked(),width<=760);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(width>1250)assert.ok((await p.locator('#cy').boundingBox()).width>=width-580);
    await checkCylinder();
  }
  // Crossing the mobile breakpoint should also work without reloading.
  await p.setViewportSize({width:1700,height:980});
  await p.waitForFunction(()=>{
    const cy=document.querySelector('#cy')._cyreg.cy;
    return cy.nodes().find(n=>n.data('record')?.id==='S01').position('y')===0;
  },null,{timeout:3000});
  await check(7,10);await checkCylinder();
  for(const query of ['p01','液压泵']){
    await p.fill('#search',query);
    await p.waitForFunction(()=>{
      const cy=document.querySelector('#cy')._cyreg.cy;
      const hit=cy.nodes('.search-match');
      if(hit.length!==1||hit.data('record').id!=='P01')return false;
      const {x,y}=hit.renderedPosition();
      return Math.abs(x-cy.width()/2)<1 && Math.abs(y-cy.height()/2)<1;
    },null,{timeout:3000});
    const opacity=await p.evaluate(()=>{
      const hit=document.querySelector('#cy')._cyreg.cy.nodes('.search-match');
      return [hit.effectiveOpacity(),hit.siblings().first().effectiveOpacity()];
    });
    assert.deepEqual(opacity,[1,0.18]);
  }
  await p.press('#search','Escape');
  assert.equal(await p.evaluate(()=>document.querySelector('#cy')._cyreg.cy.$('.search-match,.search-dim').length),0);
  await btn('更多画布操作');await btn('隐藏分组');await check(7,10);await checkCylinder();
  await btn('更多画布操作');await btn('显示分组');
  await btn('更多画布操作');await p.selectOption('#group-type','SystemGroup');
  await check(7,10);
  assert.equal(await p.evaluate(()=>{
    const cy=document.querySelector('#cy')._cyreg.cy;
    const pumps=cy.nodes().filter(n=>n.data('record').id==='P01');
    return pumps.length===1 && pumps.parent().data('caption');
  }),'动力系统 ∩ 液压系统');
  await btn('更多画布操作');await p.selectOption('#group-type','SpaceGroup');
  await select('P01');
  assert.match(await p.innerText('#object-properties'),/1 号液压泵站 · SP01/);
  assert.doesNotMatch(await p.innerText('#object-relations'),/SP01|分组归属/);
  await p.locator('#relation-groups summary').last().click();
  assert.match(await p.innerText('#object-relations'),/hydraulic_oil/);
  await p.locator('.related-devices button.badge').filter({hasText:'电磁换向阀'}).click();
  assert.equal(await p.innerText('#object-id'),'V01');
  assert.deepEqual(await p.locator('.tab').allTextContents(),['设备视图','类型视图','规则视图','变量视图']);
  await p.click('#bindings-tab');
  assert.equal(await p.isVisible('#navigation'),true);
  assert.equal(await p.isVisible('#details'),false);
  assert.equal(await p.locator('.binding-path').count(),5);
  await p.selectOption('#binding-role',{label:'实测值'});
  assert.deepEqual(await p.locator('.role-tag').allTextContents(),['实测值','实测值']);
  await p.selectOption('#binding-role','');
  await p.fill('#search','c01');
  assert.deepEqual(await p.locator('.binding-path').allTextContents(),['K01.S01.stroke_pv']);
  await p.locator('#binding-rows button').filter({hasText:'C01'}).click();
  assert.equal(await p.innerText('#object-id'),'C01');
  await p.click('#bindings-tab');
  assert.equal(await p.inputValue('#search'),'c01');
  await p.press('#search','Escape');
  await p.click('#equipment-tab');
  await filter('MECHANICAL');await check(2,1);
  await filter('all');
  await select('P01');await focus(1);await check(4,4);
  await focus(2);await check(6,7);
  await focus(0);
  for(const width of [320,390,768,1366,1920]){
    await p.setViewportSize({width,height:844});
    await p.click('#bindings-tab');
    assert.equal(await p.evaluate(() => {
      const panel = document.querySelector('.binding-scroll').getBoundingClientRect();
      const count = document.querySelector('#binding-count').getBoundingClientRect();
      return panel.width > 0 && panel.height > 0 && panel.right <= innerWidth &&
        count.top >= panel.bottom && document.documentElement.clientWidth - panel.right >= 12 &&
        panel.left - document.querySelector('#navigation').getBoundingClientRect().right >= 12 &&
        document.documentElement.scrollWidth <= innerWidth;
    }),true,`绑定表格应在页面内滚动 (${width}px)`);
    if (width === 320) {
      await p.click('#show-navigation');
      await select('P01');
      assert.equal(await p.innerText('#object-id'),'P01');
    } else await p.click('#equipment-tab');
    await filter('FLUID','ELECTRICAL');
    assert.match(await p.getAttribute('#relation-trigger','aria-label'),/已选 2 类/);
    if(await p.isVisible('#show-navigation'))await p.click('#show-navigation');
    await select('P01');await focus(1);
    await focus(3);
    assert.match(await p.getAttribute('#focus-trigger','title'),/3 跳/);
    if(width===320){
      await p.click('#show-navigation');
      await select('V01');
      await focus(2);
      assert.match(await p.getAttribute('#focus-trigger','title'),/V01/);
    }
    const inOneRow=await p.evaluate(()=>{
      const bar=document.querySelector('#review-bar').getBoundingClientRect();
      const ids=['relation-trigger','aggregation-trigger','focus-trigger','search'];
      const bounds=ids.map(id=>document.getElementById(id).getBoundingClientRect()).filter(rect=>rect.width);
      return document.documentElement.scrollWidth<=innerWidth &&
        bounds.every(rect=>rect.left>=bar.left && rect.right<=bar.right && Math.abs((rect.top+rect.bottom)/2-(bar.top+bar.bottom)/2)<2) &&
        bounds[2].left>=bounds[1].right && bounds[3].left>=bounds[2].right;
    });
    assert.equal(inOneRow,true,`聚焦工具栏应保持单行 (${width}px)`);
    await focus(0);
    await p.getByRole('button',{name:'更多画布操作'}).click();
    assert.equal(await p.isVisible('#export-png'),true);
    await btn('重新布局');
    assert.equal(await p.isVisible('#relayout'),false);
  }
  await filter('FLUID');await check(4,5);
  await p.setViewportSize({width:1700,height:980});
  await p.getByRole('button',{name:'更多画布操作'}).click();
  const [download]=await Promise.all([p.waitForEvent('download'),btn('导出 PNG')]);
  const png=await fs.readFile(await download.path());
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const legendSample=await p.evaluate(async encoded=>{
    const bytes=Uint8Array.from(atob(encoded),character=>character.charCodeAt(0));
    const image=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
    const canvas=new OffscreenCanvas(image.width,image.height);
    const context=canvas.getContext('2d');
    context.drawImage(image,0,0);
    return Array.from(context.getImageData(48,image.height-48,1,1).data);
  },png.toString('base64'));
  assert.deepEqual(legendSample,[66,152,199,255]); // FLUID swatch in the single-row legend.
  await filter('all');
  await p.click('#aggregation-trigger');
  assert.deepEqual(await p.locator('#aggregation-menu label').allTextContents(),[' 并联聚合',' 串联聚合',' 总成聚合']);
  assert.equal(await p.locator('#aggregation-menu input[type="checkbox"]').count(),3);
  assert.ok(await p.isDisabled('[name="aggregation"][value="总成"]'));
  for (const value of ['并联','串联']) await p.locator('[name="aggregation"][value="'+value+'"]').check();
  await check(7,10);
  assert.match(await p.getAttribute('#aggregation-trigger','title'),/并联聚合 \+ 串联聚合/);
  await p.keyboard.press('Escape');
  await open('hydraulic-hoist');
  await p.click('#type-tab');await check(8,7);
  await select('Pump');
  await p.click('#type-topology');await check(8,9);
  assert.equal(await p.innerText('#object-id'),'Pump');
  await btn('更多画布操作');
  const [topologyPNG]=await Promise.all([p.waitForEvent('download',{timeout:5000}),btn('导出 PNG')]);
  assert.match(topologyPNG.suggestedFilename(),/类型关系拓扑[.]png$/);
  assert.equal((await fs.readFile(await topologyPNG.path())).subarray(1,4).toString(),'PNG');
  await p.click('#type-focus');await check(4,3);
  await p.click('#type-focus');await check(8,9);
  const declared=await p.evaluate(()=>{
    const cy=document.querySelector('#cy')._cyreg.cy;
    const detection=cy.edges('[relation="DETECTION"]');
    detection.emit('tap');
    return [detection.target().data('record').id,detection.style('target-arrow-shape'),
      cy.edges().filter(e=>!!e.style('label')).length];
  });
  assert.deepEqual(declared,['Actuator','triangle',9]);
  const typeGraph=await p.evaluateHandle(()=>document.querySelector('#cy')._cyreg.cy);
  for(const [mode,count] of [['selected',1],['all',9],['auto',9]]){
    await p.click('#connection-trigger');
    await p.selectOption('#connection-labels',mode);
    await p.click('#apply-connections');
    assert.equal(await typeGraph.evaluate(cy=>cy.edges().filter(e=>!!e.style('label')).length),count);
  }
  await typeGraph.dispose();
  assert.match(await p.innerText('#object-properties'),/tbox.yaml/);
  await p.click('#connection-trigger');
  for(const input of await p.locator('#connection-options input').all())
    await input.setChecked(await input.inputValue()==='FLUID');
  await p.click('#apply-connections');await check(4,4);
  await select('Pump');
  await p.click('#zoom-in');
  const topology=await p.evaluateHandle(()=>document.querySelector('#cy')._cyreg.cy);
  const before=await topology.evaluate(cy=>cy.zoom());
  await p.click('#type-tree');await check(8,7);
  assert.equal(await p.innerText('#object-id'),'Pump');
  await p.click('#type-topology');await check(4,4);
  assert.equal(await topology.evaluate(cy=>cy.container()===document.querySelector('#cy')),true);
  assert.equal(await topology.evaluate(cy=>cy.zoom()),before);
  await topology.dispose();
  await p.fill('#search','液压连接');
  assert.match(await p.innerText('#search-result'),/找到 4 个/);
  await open('stepper-motor');await check(1,0);
  assert.equal(await p.isDisabled('#relation-trigger'),true);
  await p.click('#type-tab');await check(2,1);
  await depth('全部展开');await check(3,2);
  await p.click('#type-topology');await check(0,0);
  await p.click('#connection-trigger');await p.check('#isolated-types');
  await p.click('#apply-connections');await check(3,0);
  await p.click('#type-tree');await check(3,2);
  await open('sluice-gate');
  await p.click('#bindings-tab');
  assert.match(await p.innerText('#binding-empty'),/没有已绑定/);
  await p.click('#equipment-tab');
  await check(4,5);
  await select('H01');
  await p.locator('#relation-groups summary').first().click();
  assert.match(await p.innerText('#object-relations'),/所属总成[\s\S]*G01/);
  const link = p.locator('.model-link');
  const href = await link.getAttribute('href');
  const [child] = await Promise.all([p.waitForEvent('popup'), link.click()]);
  await child.waitForLoadState();
  assert.equal(child.url(), new URL(href, p.url()).href);
  assert.equal(await child.innerText('#total-equipment'), '7');
  assert.equal(await child.innerText('#model-name'), '液压启闭机');
  await child.close();
  await select('C01');
  assert.equal(await link.count(), 0);
  await select('H02');
  assert.equal(await link.getAttribute('href'), href);
  await p.click('#type-tab');
  await select('HydraulicHoist');
  assert.equal(await link.getAttribute('href'), href);
  assert.deepEqual(errors,[]);
}

(async () => {
  const browser = await chromium.launch({channel:'chrome', headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1500,height:970},offline:true});
    await verify(page);
  } finally {
    await browser.close();
  }
})();
