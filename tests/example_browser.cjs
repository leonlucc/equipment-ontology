// Run after generating both bundled examples. See tests/README.md.
const assert = require('node:assert/strict');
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
  const filter=async rel=>{
    if(await p.isVisible('#filter-menu'))await p.selectOption('#filter-menu',rel);
    else await p.click('[data-relation="'+rel+'"]');
  };
  const group=value=>p.selectOption('[aria-label="聚合方式"]',value);
  // Optional integration fixture for the external Three Gorges model.
  if(process.env.HOIST_EXAMPLE_HTML){
    await p.goto(pathToFileURL(path.resolve(process.env.HOIST_EXAMPLE_HTML)).href);
    await check(36,34);
    await group('并联');await check(31,24);
    await group('open');await check(47,45);
    await filter('FLUID');
    await check(14,18);
    await group('并联');await check(9,8);
    assert.equal(await p.innerText('#object-id'),'并联 6');
    assert.ok((await p.innerText('#object-properties')).includes('cv6'));
    await btn('展开并联');await check(14,18);
    await p.click('#type-tab');
    await check(15,14);
    await select('Valve');await btn('展开分支');await check(21,20);
    await btn('收起分支');await check(15,14);
    await btn('全部展开');await check(34,33);
    await btn('仅前两级');await check(15,14);
    await p.click('#equipment-tab');
    await filter('MECHANICAL');await check(6,3);
    await filter('ELECTRICAL');await check(14,13);
    await filter('CONTAINS');await check(18,11);
    await filter('all');await check(47,45);
    await group('总成');await check(36,34);
    await select('prot');await btn('展开部件');await check(41,39);await btn('收起部件');await check(36,34);
    await select('P1');await btn('一跳');await check(3,2);
    await btn('二跳');await check(5,5);
    await btn('返回全图');await check(36,34);
    await p.setViewportSize({width:390,height:844});await filter('FLUID');await check(14,18);
    await group('并联');await check(9,8);
  }
  await p.setViewportSize({width:1700,height:980});
  const open=dir=>p.goto(pathToFileURL(path.resolve(__dirname,'../assets/examples',dir,'visualization/topology.html')).href);
  await open('hydraulic-hoist');await check(7,12);
  assert.deepEqual(await p.locator('.tab').allTextContents(),['设备视图','类型视图','规则视图']);
  await filter('MECHANICAL');await check(2,1);
  await filter('all');
  await select('P01');await btn('一跳');await check(4,5);
  await btn('二跳');await check(7,12);
  await btn('返回全图');
  await p.setViewportSize({width:390,height:844});
  await filter('FLUID');await check(3,3);
  await p.setViewportSize({width:1700,height:980});
  await group('总成');await check(1,0);
  await group('open');await check(7,12);
  await open('stepper-motor');await check(1,0);
  await p.click('#type-tab');await check(2,1);
  await btn('全部展开');await check(3,2);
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
