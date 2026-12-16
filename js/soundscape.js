/* Short mono samples are synthesized once per audio context. All layers of one
 * gesture share a buffer, a panner, a volume envelope and a concurrency slot. */
(() => {
  "use strict";
  const rate = 22050;
  const tone = (hz, end, length, level, delay=0, color=0) => ({hz,end,length,level,delay,color});
  const air = (hz, length, level, delay=0, hp=0, attack=.006) => ({hz,length,level,delay,hp,attack,noise:true});
  const tap = (hz, delay=0, level=.13) => tone(hz,hz*.52,.115,level,delay,.25);
  const ring = (hz, delay=0, level=.055, length=.48) => tone(hz,hz*.998,length,level,delay);
  const chime = (...notes) => notes.map((hz,i)=>ring(hz,.095*i,.075,.68));
  const grit = (hz,count,spacing=.037) => Array.from({length:count},(_,i)=>
    air(hz*(1+.25*Math.sin(i*5)),.074,.13/(1+i*.23),spacing*i));
  const beat = [tap(95,0,.14),tap(82,.18,.095)];
  const wood = [tap(290),tap(152,.025),air(880,.11,.1)];
  const stone = [tap(183),air(2100,.12,.16),ring(576,.015,.036,.15)];
  const bank = {};
  function group(bus, cues, outdoor = false) {
    for (const [name,layers] of Object.entries(cues)) bank[name]={bus,layers,outdoor};
  }

  group("ambient", {
    descend:[air(390,.85,.18),tone(163,47,.92,.14),...grit(1250,5,.094)],
    deeper:[tone(106,35,1.12,.15),tone(245,74,.82,.06,.11),air(560,.8,.12)],
    ascend:[air(960,.75,.11),tone(130,340,.65,.055),ring(487,.18,.03)],
    surface:[air(1450,1,.1),...chime(392,587,784)],
    drip:[tone(770,1540,.087,.065),ring(1380,.12,.024),ring(1370,.32,.014)],
    rubble:[...grit(670,7,.089),tap(106,.14,.075),tap(93,.4,.04)],
    caveEcho:[tap(210,.11,.04),air(540,.2,.04,.19),tap(193,.29,.021)],
    bubble:[tone(100,184,.16,.055),tone(85,171,.12,.04,.18)],
    furnace:[air(610,1.7,.12),...grit(1740,6,.21),tap(400,.62,.035)],
    dungeon:[ring(146,0,.115,1.6),ring(219,.06,.09,1.4),ring(311,.22,.06,1.3),ring(622,.4,.03,1)],
    cageSpawn:[tone(120,560,.36,.085,0,.24),air(1900,.31,.085),tap(89,.23,.17)],
    roofDrop:[air(1250,.28,.11,0,260,.045),air(780,.34,.095,.05,180,.06),air(1850,.20,.06,.11,500,.035)],
  });
  group("ambient", {
    raindrop:[air(4200,.24,.10,0,950,.035),air(2300,.34,.11,.03,480,.055),air(5600,.20,.075,.09,1800,.03)],
    waterDrop:[air(3600,.32,.11,0,650,.04),air(5800,.24,.085,.04,1600,.028),air(1700,.36,.085,.08,380,.055)],
    leafRustle:[air(2600,.92,.11,0,820,.16),air(3900,.82,.085,.28,1350,.14),air(1750,.65,.075,.62,620,.12)],
    frog:[tone(185,255,.16,.065,0,.55),tone(255,165,.12,.045,.14,.45),tone(195,270,.17,.06,.42,.55),tone(270,175,.13,.04,.56,.45)],
  }, true);
  group("action", {
    steam:[air(5200,.88,.17),air(970,.53,.14),...grit(2700,5,.07)],
    melt:[air(3210,.21,.11),tone(290,90,.19,.055)],
    cageBreak:[...grit(3200,6),ring(380),ring(620,.07),tone(520,55,.57,.09,.08)],
    treasure:chime(294,440,554,659,880),
    relic:[...chime(523,784,1047),ring(1568,.27,.035,1.1)],
    deflect:[ring(1430,0,.062,.26),ring(969,.02,.045,.27),tap(310)],
    coal:[tap(170),...grit(940,4)],
    metal:[...stone,ring(1180),ring(1825,.02,.025,.32)],
    powder:[tap(212),air(1900,.31,.16),...grit(2800,4)],
    crystal:[tap(377),ring(1320),ring(1980,.045,.045),air(2350,.13,.09)],
    obsidian:[tap(118,0,.2),ring(433),ring(952,.02,.042),air(810,.22,.18)],
    rare:chime(932,1397),
    fell:[...grit(730,4,.057),tone(190,56,.34,.083,0,.25),tap(97,.31,.105),air(1550,.39,.105,.28)],
    crack:[tap(570),air(2400,.075,.13),tap(395,.067,.07)],
    broken:[...grit(1730,4),tap(366),ring(1390,0,.042,.12),tone(266,68,.27,.13,.07,.3)],
    replace:[tap(410,.22),ring(807,.26,.05,.2)],
    gold_pickaxe:[...grit(1920,8),...stone,ring(1174,.045),tap(243,.11),ring(1568,.18)],
    gold_axe:[...wood,...grit(815,6),tap(155,.13),tap(96,.22,.11),air(1300,.36,.095,.15)],
    gold_shovel:[air(450,.44,.25),...grit(760,6,.045),tap(140),tap(101,.11)],
    gold_hoe:[tap(162),tap(190,.088),tap(147,.176),...grit(670,6,.048)],
    jewel:[ring(1400,0,.042,.22),ring(1910,.048,.028,.23)],
    necklace:chime(330,494,659),
    light:[air(945,.27,.12),tone(190,342,.16,.045)],
    extinguish:[air(2450,.28,.084),tone(260,84,.23,.036)],
    doorOpen:[tap(343),tone(270,497,.26,.04,.04,.4),air(750,.19,.075)],
    doorClose:[tone(402,240,.21,.035,0,.42),tap(151,.14),tap(309,.19)],
    chestOpen:[tap(543),tone(142,303,.22,.066,.045,.45),tap(244,.2,.072)],
    chestClose:[tone(280,142,.14,.04),tap(130,.092),tap(504,.135,.06)],
    woodPlace:wood, stonePlace:stone, glassPlace:[tap(515),ring(1480)],
    woodBreak:[...wood,...grit(650,5)], stoneBreak:[...stone,...grit(1450,6)],
    glassBreak:[ring(1972),ring(1225,.06),...grit(4280,5)],
    plant:[air(980,.13,.105),tap(321,.04,.068)],
    fertilize:[air(490,.21,.18),tap(153),tap(195,.09,.07)],
    harvest:[air(2870,.29,.115),...grit(1570,4),tap(305,.06,.07)],
    sleep:chime(494,370,294),wake:chime(392,494,587,784),
    eat:[...grit(1400,3),air(700,.12,.1,.16),tone(235,110,.18,.07,.21,.3)],
    pickup:[tone(610,995,.092,.053),ring(1160,.052,.03,.14)],
    drop:[air(1170,.12,.08),tap(202,.065,.09)],
    bag:[air(1320,.24,.09),tap(250,.05,.065)],
    switchSlot:[tap(422,0,.045),air(820,.068,.055)],
    sort:[tap(360,0,.06),tap(490,.055,.06),tap(620,.11,.06)],
    confirm:[ring(550,0,.035,.128),ring(825,.05,.03,.14)],
    map:[air(1950,.2,.086),air(840,.16,.084,.064)],
    ready:[ring(880,0,.03,.22),ring(1174,.064,.025,.25)],
    unavailable:[tone(223,154,.105,.053,0,.28),tap(205,.085,.036)],
    wetStep:[air(2400,.22,.15,0,460,.022),air(5200,.19,.12,.03,1450,.016),air(3600,.17,.085,.085,900,.024)],
  });
  group("combat", {
    burn:[air(1920,.47,.18),...grit(3500,4),tone(202,80,.28,.08)],
    scorch:[air(2110,.25,.12),...grit(1500,3)],
    fireBreath:[air(920,.88,.13),tone(148,76,.78,.072,0,.55),air(2150,.42,.055,.14)],
    swing:[air(1280,.21,.16),tone(410,111,.15,.052)],
    strike:[tap(157,.038,.17),air(680,.14,.16,.033)],
    bow:[tone(448,105,.2,.085,0,.37),air(2460,.19,.09),tap(440)],
    volley:[...wood,ring(1110,0,.042,.15),...grit(2410,3,.02),tone(570,87,.18,.115,.033,.3)],
    arrowWood:[tap(192),air(770,.16,.094),tone(355,299,.16,.032,.02)],
    arrowStone:[tap(336),ring(1460,0,.038,.22),air(1660,.13,.084)],
    impact:[air(2140,.065,.075),tap(316,0,.04)],
    slash:[air(1430,.4,.2),tone(980,150,.32,.105),ring(1320,.04),ring(1760,.09,.037)],
    jet:[air(1360,.46,.19),air(415,.4,.215),...grit(1960,6,.046),tone(403,159,.27,.042)],
    splash:[air(1620,.2,.14),tone(470,175,.108,.05),tone(610,280,.09,.04,.046)],
    flee:[...grit(740,4,.073),tap(200,.04,.058),tap(230,.16,.048)],
    zombieAlert:[tone(112,80,.61,.125,0,.68),tone(158,109,.45,.044,.06,.5),air(720,.52,.09)],
    jump:[tone(270,590,.125,.052),air(1710,.15,.077)],
    land:[tap(143),...grit(730,3)],
    enderAlert:[tone(132,802,.27,.058,0,.35),tone(975,320,.32,.04,.1),ring(245,.025)],
    sharkAlert:[tone(99,41,.56,.183),air(360,.43,.16),tap(110,.13)],
    shot:[air(2300,.045,.045),tone(876,240,.055,.039,0,.19),tone(135,70,.04,.03)],
    blink:[air(1800,.22,.075),tone(240,980,.12,.09),tone(780,150,.2,.075,.06)],
    burst:[tone(97,493,.26,.11,0,.26),ring(681,0,.044),air(2110,.27,.092)],
    monsterDeath:[tone(198,42,.47,.096,0,.4),air(1400,.49,.12),ring(278,.05,.034)],
    animalDeath:[tone(365,116,.34,.073,0,.25),air(780,.29,.07)],
    shield:[ring(739),ring(1108,.02),tone(480,730,.18,.052)],
    reviveStart:[ring(262,0,.126,1.3),ring(523,.015,.07,1),ring(784,.04,.056,.86)],
    revivePulse:[...beat,ring(392,.04,.043,.46)],
    revive:[...chime(392,494,587,784),ring(988,.23,.044,1.1)],
    death:[ring(294,0,.097,.94),ring(220,.2,.087,1.12),ring(147,.43,.112,1.46)],
    rebirth:chime(330,440,554,880),
    breath:[air(470,.53,.18),tone(260,441,.14,.048),tone(385,564,.1,.029,.18)],
    hunger:[tone(107,67,.42,.082,0,.57),tone(92,118,.25,.056,.26,.43)],
    heart:beat,
  });

  // Animals keep their individual idle calls but share the original hurt sample.
  for (const [species,pitch,color] of [
    ["sheep",355,.52],["pig",173,.68],["cow",118,.64],["algorithm_chicken",740,.37],
    ["small_fish",663,0],["shark",83,0],["spider",887,.47],
    ["savage_archer",193,.52],["zombie",108,.72],["dark_lucian",248,.32],["enderman",464,.21],
    ["nailong",530,.41]
  ]) {
    const aquatic = !color;
    const call = [
      tone(pitch,pitch*1.32,.13,.077,0,color),
      tone(pitch*1.2,pitch*.74,.235,.089,.092,color),
      air(aquatic?920:pitch*4,.25,aquatic ? .135 : .061)
    ];
    if(species==="algorithm_chicken") call.push(tone(817,560,.118,.064,.238,.41));
    if(species==="spider") call.push(...grit(3750,4));
    if(species==="enderman") call.push(tone(217,722,.29,.055,.06));
    if(species==="pig") call.push(tap(130,.19,.095));
    if(species==="cow") call.push(tone(104,88,.24,.065,.12,color));
    if(species==="nailong") call.push(tone(690,420,.16,.075,.07,color));
    if (["sheep","pig","cow","algorithm_chicken","small_fish","shark"].includes(species)) {
      group("ambient",{["idle_"+species]:call.map(l=>({...l,level:l.level*.42,length:l.length*1.5}))});
    } else {
      group("combat",{["hurt_"+species]:call});
    }
  }

  // Use a private stream for sound variation so playing a cue cannot change a
  // random encounter or a loot roll. Fade both ends of every layer.
  function sample(ctx,layers,random) {
    const size = Math.ceil(rate*Math.max(...layers.map(l=>l.delay+l.length)))+1;
    const buffer = ctx.createBuffer(1,size,rate);
    const data = buffer.getChannelData(0);
    for (const {hz,end,length,level,delay,color,noise,hp=0,attack} of layers) {
      const start=Math.floor(rate*delay), n=Math.floor(length*rate);
      const k=1-Math.exp(-2*Math.PI*hz/rate);
      const kh=hp ? 1-Math.exp(-2*Math.PI*hp/rate) : 0;
      let phase=0, low=0, hpLow=0;
      for(let i=0;i<n;i++) {
        const u=i/n;
        const envelope=Math.min(1,i/(rate*(noise ? (attack || .006) : .003))) * (1-u)**(noise?1.6:2.45);
        let wave;
        if(noise) {
          low+=k*(random()*2-1-low);
          if(kh>0) {
            hpLow+=kh*(low-hpLow);
            wave=low-hpLow;
          } else {
            wave=low;
          }
        } else {
          phase+=2*Math.PI*(hz+(end-hz)*u)/rate;
          wave=Math.sin(phase);
          if(color) wave+=color*(Math.sin(2*phase)+.42*Math.sin(3*phase));
        }
        data[start+i]+=wave*level*envelope;
      }
    }
    return buffer;
  }

  // Trim once on cache fill, before distance and user volume. Keep a single
  // gain for the whole gesture so quiet tails and the original attack survive.
  function balance(buffer, priority) {
    const data=buffer.getChannelData(0);
    const short=Math.round(rate*.08), long=Math.round(rate*.30);
    let peak=0, brief=0, sustained=0, maxBrief=0, maxSustained=0;
    for(let i=0;i<data.length;i++) {
      const power=data[i]*data[i];
      peak=Math.max(peak,Math.abs(data[i]));
      brief+=power-(i>=short ? data[i-short]**2 : 0);
      sustained+=power-(i>=long ? data[i-long]**2 : 0);
      maxBrief=Math.max(maxBrief,brief);
      maxSustained=Math.max(maxSustained,sustained);
    }
    // A little headroom for danger cues. Never amplify quiet UI or ambience.
    const scale=priority ? 1.2 : 1;
    const gain=Math.min(1,.16*scale/peak,
      .045*scale/Math.sqrt(maxBrief/short),.034*scale/Math.sqrt(maxSustained/long));
    if(gain<1) for(let i=0;i<data.length;i++) data[i]*=gain;
    return buffer;
  }

  const buses = ["music","ambient","action","combat"];
  const storageKey="wilds.volume.v1";
  function readVolumes() {
    let saved;
    try { saved=JSON.parse(localStorage.getItem(storageKey)); } catch { /* private browsing */ }
    return Object.fromEntries(buses.map(key=>[key,Number.isFinite(saved?.[key]) ?
      Math.min(1,Math.max(0,saved[key])):1]));
  }

  const intervals={shot:.035,blink:.08,impact:.115,arrowWood:.1,arrowStone:.1,steam:.24,pickup:.13,
    heart:1.18,hunger:16,breath:1.65,burn:.62,scorch:.48,fireBreath:.25,unavailable:.33,
    ready:.35,rare:.4,flee:.36,monsterDeath:.19,animalDeath:.23,shield:.16,
    raindrop:.14,waterDrop:.18,roofDrop:.22,leafRustle:1.2,frog:2.2,wetStep:.24};
  const important=new Set(["reviveStart","revivePulse","revive","death","rebirth","heart","breath","broken","shield"]);
  const size=Wilds.CONFIG.TILE_SIZE;
  class Soundscape {
    constructor(ctx,master,volumes) {
      this.ctx=ctx;
      this.seed=123872;
      this.random=()=>((this.seed=Math.imul(this.seed,1664525)+1013904223>>>0)/4294967296);
      this.bus={};
      for(const id of buses) {
        const gain=ctx.createGain();
        gain.gain.value=volumes[id];
        gain.connect(master);
        this.bus[id]=gain;
      }
      this.outdoor=ctx.createGain();
      this.outdoorFilter=ctx.createBiquadFilter?.() || null;
      if(this.outdoorFilter) {
        this.outdoorFilter.type="lowpass";
        this.outdoorFilter.frequency.value=16000;
        this.outdoor.connect(this.outdoorFilter);
        this.outdoorFilter.connect(this.bus.ambient);
      } else {
        this.outdoor.connect(this.bus.ambient);
      }
      this.buffers=new Map();
      this.voices=new Set();
      this.loops=new Map();
      this.next=new Map();
      this.visited=new WeakSet();
      this.alerted=new WeakSet();
      this.opened=new WeakSet();
    }

    setVolume(id,value) {
      this.bus[id].gain.setTargetAtTime(value,this.ctx.currentTime,.015);
      if(id==="combat") this.animalVolume=value;
    }

    createMediaVoices(url,master,onStop) {
      this.animalVolume=this.bus.combat.gain.value;
      const voices=[];
      // file:// permits native audio playback but may silence MediaElementSource
      // for local files. Apply the same volume and distance directly in that case.
      for(let i=0;i<2;i++) {
        const clip=new Audio(url);
        clip.preload="auto";
        const voice={clip,master};
        if(location.protocol!=="file:" && this.ctx.createStereoPanner) {
          voice.pan=this.ctx.createStereoPanner();
          this.ctx.createMediaElementSource(clip).connect(voice.pan);
          voice.pan.connect(this.bus.combat);
        }
        voices.push(voice);
      }
      this.ctx.addEventListener("statechange",()=>{
        if(this.ctx.state!=="running") onStop();
      });
      return voices;
    }

    stopMediaVoices(voices) {
      for(const voice of voices || []) voice.clip.pause();
    }

    playMediaVoice(voices,nextKey,mob,baseVolume,cooldown) {
      const now=this.ctx.currentTime;
      if(this.ctx.state!=="running" || !this.animalVolume || now<(this.next.get(nextKey) || 0)) return;
      const {level,pan}=this.spatial(mob);
      if(!level) return;
      const voice=voices?.find(v=>v.clip.paused || v.clip.ended);
      if(!voice) return;
      const clip=voice.clip;
      clip.volume=Math.min(1,baseVolume*level*(voice.pan ? 1 : this.animalVolume*voice.master.gain.value));
      if(voice.pan) voice.pan.pan.value=pan;
      clip.currentTime=0;
      this.next.set(nextKey,now+cooldown);
      clip.play().catch(()=>{});
    }

    prepareAnimalHurt(url,master) {
      this.animalVoices=this.createMediaVoices(url,master,()=>this.stopAnimalHurt());
    }

    stopAnimalHurt() {
      this.stopMediaVoices(this.animalVoices);
    }

    animalHurt(mob) {
      // The original stereo WAV peaks around 0.42 RMS over 80 ms.
      this.playMediaVoice(this.animalVoices,"animalHurt",mob,.16,.16);
    }

    prepareNailongLaugh(url,master) {
      this.nailongLaughVoices=this.createMediaVoices(url,master,()=>this.stopNailongLaugh());
    }

    stopNailongLaugh() {
      this.stopMediaVoices(this.nailongLaughVoices);
    }

    nailongLaugh(mob) {
      this.playMediaVoice(this.nailongLaughVoices,"nailongLaugh",mob,.28,1.8);
    }

    buffer(name) {
      if(!this.buffers.has(name)) {
        const layers=bank[name]?.layers;
        this.buffers.set(name,layers
          ? balance(sample(this.ctx,layers,this.random),important.has(name))
          : this.loopBuffer(name));
      }
      return this.buffers.get(name);
    }

    spatial(point,radius=17) {
      if(!point || !this.player) return {level:1,pan:0};
      const dx=(point.x ?? (point.tx+.5)*size)-this.player.x;
      const dy=(point.y ?? (point.ty+.5)*size)-this.player.y;
      const d=Math.hypot(dx,dy)/size;
      return {level:Math.min(1,Math.max(0,(radius-d)/(radius-2))),
        pan:Math.max(-.92,Math.min(.92,dx/(11*size)))};
    }

    play(name,point) {
      const sound=bank[name], now=this.ctx.currentTime;
      if(!sound || now<this.next.get(name) || this.ctx.state==="closed") return;
      const {level,pan}=this.spatial(point,name==="shot"?18:17);
      if(!(level>0) || this.voices.size>=(important.has(name)?24:18)) return;
      const targetBus=sound.outdoor ? this.outdoor : this.bus[sound.bus];
      const voice=this.voice(name,targetBus,level,pan,false);
      this.next.set(name,now+(intervals[name]??.085));
      return voice;
    }

    voice(name,bus,level,pan,loop) {
      const ctx=this.ctx, src=ctx.createBufferSource(), gain=ctx.createGain();
      src.buffer=this.buffer(name);
      src.loop=loop;
      if(!loop) src.playbackRate.value=.965+this.random()*.07;
      gain.gain.value=level;
      const panner=ctx.createStereoPanner?.();
      src.connect(gain);
      if(panner) {
        panner.pan.value=pan;
        gain.connect(panner);
        panner.connect(bus);
      } else gain.connect(bus);
      const voice={src,gain,panner};
      this.voices.add(voice);
      src.onended=()=>{
        src.disconnect();gain.disconnect();panner?.disconnect();
        this.voices.delete(voice);
      };
      src.start();
      return voice;
    }

    // A single loop for the nearest source of each kind, even in a lava lake.
    loopBuffer(name) {
      const buffer=this.ctx.createBuffer(1,rate*2,rate);
      const data=buffer.getChannelData(0);
      let low=0;
      for(let i=0;i<data.length;i++) {
        const t=i/rate;
        if(name==="cage") {
          data[i]=(.027+.011*Math.sin(3*Math.PI*t))*(Math.sin(2*Math.PI*107*t)+.34*Math.sin(2*Math.PI*161*t));
        } else {
          low+=.082*(this.random()*2-1-low);
          data[i]=low*(.24+.07*Math.sin(5*Math.PI*t))*Math.min(1,i/180,(data.length-i)/180);
        }
      }
      return buffer;
    }

    fade(voice) {
      const now=this.ctx.currentTime;
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0,now,.033);
      voice.src.stop(now+.16);
    }

    loop(name,point,radius) {
      const {level,pan}=this.spatial(point,radius);
      let voice=this.loops.get(name);
      if(!point || !level) {
        if(voice) {this.fade(voice);this.loops.delete(name);}
        return;
      }
      if(!voice) {
        voice=this.voice(name,this.bus.ambient,0,pan,true);
        this.loops.set(name,voice);
      }
      voice.gain.gain.setTargetAtTime(level,this.ctx.currentTime,.17);
      voice.panner?.pan.setTargetAtTime(pan,this.ctx.currentTime,.1);
    }

    listen(game) {
      this.player=game.player;
      if(this.world===game.world) return;
      this.world=game.world;
      this.stopAnimalHurt();
      this.stopNailongLaugh();
      for(const voice of this.voices) this.fade(voice);
      this.voices.clear();
      this.next.clear();
      this.loops.clear();
      this.indoor=null;
      this.nextCheck=0;
      this.nextCave=this.ctx.currentTime+3;
      this.nextAnimal=this.ctx.currentTime+4;
      this.nextBubble=0;
      this.nextDrop=0;
      this.nextRoofDrop=0;
      this.nextLeaf=0;
      this.nextFrog=0;
    }

    firstChest(object) {
      if(this.opened.has(object)) return;
      this.opened.add(object);
      this.play("treasure",object);
    }

    firstDungeon(room) {
      if(this.visited.has(room)) return;
      this.visited.add(room);
      this.play("dungeon");
    }

    accessories(game) {
      const items=game.isCreative() ? [] : game.inventory.accessories.filter(Boolean).map(s=>s.itemId);
      const before=this.worn || [];
      this.worn=items;
      if(game.isDead) return;
      if(items.length!==before.length || items.some(id=>!before.includes(id))) this.play("jewel");
      for(const [effect,on,off] of [["light","light","extinguish"],["health","necklace"]]) {
        const has=id=>Wilds.ITEMS[id].passive===effect;
        if(items.some(has) && !before.some(has)) this.play(on);
        if(off && !items.some(has) && before.some(has)) this.play(off);
      }
    }

    material(item) {
      const type=item?.placeType ?? item?.type;
      if(type==="glass" || item?.material==="glass") return "glass";
      if((item?.itemId ?? item?.id)==="marble_floor") return "stone";
      return Wilds.Buildings.miningTool(type)==="axe" ? "wood" : "stone";
    }

    fixture(item,point,operation) {
      if(item.type==="monster_cage" && operation==="Break") this.play("cageBreak",point);
      else this.play(this.material(item)+operation,point);
    }

    impact(game,projectile,x,y) {
      if(projectile.type==="culling_bullet") return this.play("impact",{x,y});
      const tx=Math.floor((x+Math.sign(projectile.vx)*.5)/size);
      const ty=Math.floor((y+Math.sign(projectile.vy)*.5)/size);
      const wood=game.world.featureAt(tx,ty)===Wilds.FEATURE.TREE ||
        this.material(game.placedObjectAt(tx,ty))==="wood";
      this.play(wood?"arrowWood":"arrowStone",{x,y});
    }

    update(game) {
      this.listen(game);
      const now=this.ctx.currentTime;
      if(now<this.nextCheck) return;
      this.nextCheck=now+.18;
      const p=this.player, world=this.world;
      const inside=Boolean(game.closedRoomAtPosition(p.x,p.y));
      if(this.indoor!==inside) {
        this.indoor=inside;
        this.outdoor.gain.setTargetAtTime(inside ? .29 : 1,now,.18);
        this.outdoorFilter?.frequency.setTargetAtTime(inside ? 720 : 16000,now,.18);
      }
      if(!game.isDead && !game.isCreative()) {
        if(p.health>0 && p.health<=p.maxHealth*.2) this.play("heart");
        if(p.oxygen<=2.5 && p.isDiving) this.play("breath");
        if(p.satiety<=0) this.play("hunger");
      }
      for (const mob of game.mobs) {
        if (!mob.aggro || mob.dying) this.alerted.delete(mob);
        else if(!this.alerted.has(mob)) {
          this.alerted.add(mob);
          const cue={enderman:"enderAlert",zombie:"zombieAlert",shark:"sharkAlert"}[mob.type];
          if(cue) this.play(cue,mob);
        }
      }
      const room=world.dungeon;
      const active=room?.cage && game.placedObjects.get(room.cage.storageKey)===room.cage;
      this.loop("cage",active?room.cage:null,9);
      if(world.depth) {
        if(now>=this.nextCave) {
          this.play(this.random()<.69?"drip":"rubble");
          this.nextCave=now+5+this.random()*10;
        }
        let lava, best=(size*9)**2;
        for(const source of world.lava.values()) {
          const d=(source.x-p.x)**2+(source.y-p.y)**2;
          if(d<best) {best=d;lava=source;}
        }
        this.loop("lava",lava,9);
        if(lava && now>=this.nextBubble) {
          this.play("bubble",lava);
          this.nextBubble=now+.32+this.random()*1.21;
        }
      } else if(now>=this.nextAnimal) {
        const nearby=game.mobs.filter(m=>!m.monster && !m.dying && !m.aggro && this.spatial(m,9).level>0);
        if(nearby.length) {
          const mob=nearby[Math.floor(this.random()*nearby.length)];
          this.play("idle_"+mob.type,mob);
        }
        this.nextAnimal=now+5+this.random()*8;
      }
      if(!world.depth) {
        const weather=game.weatherAt?.();
        const storm=weather==="storm";
        if(weather==="rain" || storm) {
          if(inside) {
            if(now>=this.nextRoofDrop) {
              const angle=this.random()*Math.PI*2, dist=(2+this.random()*4)*size;
              this.play("roofDrop",{x:p.x+Math.cos(angle)*dist,y:p.y+Math.sin(angle)*dist});
              this.nextRoofDrop=now+(storm?.22+this.random()*.43:.38+this.random()*.72);
            }
          } else {
            if(now>=this.nextDrop) {
              const angle=this.random()*Math.PI*2, dist=(2+this.random()*5)*size;
              const px=p.x+Math.cos(angle)*dist, py=p.y+Math.sin(angle)*dist;
              const tx=Math.floor(px/size), ty=Math.floor(py/size);
              const cue=world.terrainAt?.(tx,ty)===Wilds.TERRAIN.OCEAN?"waterDrop":"raindrop";
              this.play(cue,{x:px,y:py});
              this.nextDrop=now+(storm?.26+this.random()*.42:.42+this.random()*.68);
            }
            if(now>=this.nextLeaf) {
              const ptx=Math.floor(p.x/size), pty=Math.floor(p.y/size), trees=[];
              for(let dy=-6;dy<=6;dy+=2) {
                for(let dx=-6;dx<=6;dx+=2) {
                  if(world.featureAt?.(ptx+dx,pty+dy)===Wilds.FEATURE.TREE) trees.push({tx:ptx+dx,ty:pty+dy});
                }
              }
              if(trees.length) {
                const tree=trees[Math.floor(this.random()*trees.length)];
                this.play("leafRustle",tree);
              }
              this.nextLeaf=now+(storm?1.6+this.random()*2.2:2.8+this.random()*3.4);
            }
            if(weather==="rain" && now>=this.nextFrog) {
              const ptx=Math.floor(p.x/size), pty=Math.floor(p.y/size), spots=[];
              for(let dy=-6;dy<=6;dy+=3) {
                for(let dx=-6;dx<=6;dx+=3) {
                  const t=world.terrainAt?.(ptx+dx,pty+dy);
                  if(t===Wilds.TERRAIN.GRASS || t===Wilds.TERRAIN.OCEAN) spots.push({tx:ptx+dx,ty:pty+dy});
                }
              }
              if(spots.length) {
                const spot=spots[Math.floor(this.random()*spots.length)];
                this.play("frog",spot);
              }
              const hour=game.clock?.hours ?? 12;
              const night=hour>=18 || hour<6;
              this.nextFrog=now+(night?5+this.random()*6:8+this.random()*8);
            }
          }
        }
      }
    }
  }

  Wilds.Soundscape=Soundscape;
  Wilds.soundSettings={buses,readVolumes,storageKey};
  Wilds.soundNames=Object.keys(bank);
})();
