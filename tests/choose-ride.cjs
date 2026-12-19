const {chromium,webkit}=require(process.env.PW_MODULE || 'playwright');
const assert=require('node:assert/strict');
const base='http://127.0.0.1:5173';
const dir=require('node:path').join(__dirname,'..','.vr-local');
let browser,phone;
async function run(){
  const conf=await (await fetch(base+'/connect-info')).json();
  browser=process.env.USE_WEBKIT ? await webkit.launch({headless:true}) :
    await chromium.launch({headless:true,executablePath:process.env.CHROME,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--no-proxy-server']});
  phone=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  let pose;
  const errors=[];
  phone.on('pageerror',e=>errors.push(e.message));
  phone.on('websocket',ws=>{
    if(ws.url().includes('/ws/relay')) ws.on('framesent',e=>{
      const msg=JSON.parse(String(e.payload));
      if(msg.type==='device_telemetry')pose=msg.telemetry;
    });
  });
  await phone.goto(conf.preview,{waitUntil:'domcontentloaded'});
  await phone.getByRole('button',{name:'Enter stereo VR'}).tap();
  await phone.getByText(/Look at button 1/).first().waitFor({timeout:35000});
  await phone.keyboard.press('d');
  await phone.waitForTimeout(5500);
  await phone.keyboard.press('c');
  assert.equal(await phone.locator('[data-ride-choice]').count(),0);
  assert.equal(pose.scenarioId,'vienna_door_hog');
  assert.equal(pose.phase,'doors_open');
  // Use the operator protocol, restricted to this test browser's own device.
  const operator=await browser.newPage();
  await operator.goto(base+'/connect');
  const rides=['fragile_delivery','step_out_back','s1_no_intervention','trapped_exit',
    'two_way_exchange','mid_ride_wheelchair','elderly_handrail','family_stroller',
    'bulky_luggage_cart','partial_compliance','empty_light','truly_full_wait_next',
    'skip_full_onboard','skip_empty_lobby','jev_adaptive_75','vienna_door_hog','vienna_door_hog'];
  const deviceId=pose.deviceId;
  assert.ok(deviceId && deviceId!=='ALL');
  await operator.evaluate(deviceId=>new Promise((resolve,reject)=>{
    const ws=window.testOperator=new WebSocket('ws://127.0.0.1:5173/ws/relay');
    ws.onerror=()=>reject(new Error('relay unavailable'));
    ws.onopen=()=>{
      ws.send(JSON.stringify({type:'register',role:'admin',deviceId:'qa-'+deviceId}));
      resolve();
    };
  }),deviceId);
  for(const scenarioId of rides) {
    const previousRun=pose.runNumber;
    await operator.evaluate(({deviceId,scenarioId})=>{
      window.testOperator.send(JSON.stringify({type:'admin_command',commandId:'qa-'+Date.now(),
        targetDeviceId:deviceId,sentAt:Date.now(),
        action:{kind:'force_scenario',scenarioId,liftType:'standard',persona:'commuter',startFloor:10}}));
    },{deviceId,scenarioId});
    for(let i=0;i<100 && pose.runNumber===previousRun;i++)await phone.waitForTimeout(120);
    assert.ok(pose.runNumber>previousRun,'operator started another run of '+scenarioId);
    assert.equal(pose.scenarioId,scenarioId);
    if(scenarioId==='vienna_door_hog'){
      // A previously expired tutorial must get a fresh timer, even on a same-ride replay.
      await phone.waitForTimeout(1200);
      assert.deepEqual(pose.vr?.practiceSpot,[pose.playerXcm+100,pose.playerYcm+35]);
      assert.equal(await phone.getByText(/Look down to your right/).count(),2);
    } else {
      assert.equal(pose.vr?.practiceSpot,undefined);
    }
    console.log('Operator selected',scenarioId);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS headset ignores stick hold, targeted admin scenario change works');
}
run().catch(async e=>{console.error(e.message);if(phone)console.log((await phone.locator('body').innerText()).slice(0,460));process.exitCode=1;}).finally(()=>browser?.close());
