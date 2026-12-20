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
    assert.equal(await p.locator('#object-properties h4').last().innerText(),'关联设备');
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
  await open('hydraulic-hoist');await check(8,17);
  assert.deepEqual(await p.locator('.tab').allTextContents(),['设备视图','类型视图','规则视图']);
  await filter('MECHANICAL');await check(2,1);
  await filter('all');
  await select('P01');await focus(1);await check(5,8);
  await focus(2);await check(8,17);
  await focus(0);
  for(const width of [320,390,768,1366,1920]){
    await p.setViewportSize({width,height:844});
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
  for (const value of ['并联','串联','总成']) await p.locator('[name="aggregation"][value="'+value+'"]').check();
  assert.match(await p.getAttribute('#aggregation-trigger','title'),/并联聚合 \+ 串联聚合 \+ 总成聚合/);
  await check(1,0);
  await p.locator('[name="aggregation"][value="总成"]').uncheck();
  await check(8,17);
  assert.match(await p.getAttribute('#aggregation-trigger','title'),/并联聚合 \+ 串联聚合/);
  await p.keyboard.press('Escape');
  await open('stepper-motor');await check(1,0);
  assert.equal(await p.isDisabled('#relation-trigger'),true);
  await p.click('#type-tab');await check(2,1);
  await depth('全部展开');await check(3,2);
  await open('sluice-gate');
  await check(4,5);
  await select('H01');
  const link = p.locator('.model-link');
  const href = await link.getAttribute('href');
  const [child] = await Promise.all([p.waitForEvent('popup'), link.click()]);
  await child.waitForLoadState();
  assert.equal(child.url(), new URL(href, p.url()).href);
  assert.equal(await child.innerText('#total-equipment'), '8');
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
