// BANPIK 추천 엔진: 화면과 분리된 계산 코드. 브라우저(<script src="engine.js">)와 Node(require) 둘 다에서 돌아.
// create(curated, meta) → 엔진 객체. 드래프트 상태(S)와 계정(ACC)은 bind(S, ACC)로 넘겨.
(function(root){
'use strict';
function create(D,MT){
let S={map:0,first:true,rank:'mid',own:true,me:0,ub:[null,null,null],eb:[null,null,null],up:[null,null,null],ep:[null,null,null],act:null};
let ACC={tag:'',b:{}};
function bind(s,acc){if(s)S=s;if(acc)ACC=acc}
const CLS={T:['탱커','#e0483a'],A:['어쌔신','#9b4fe0'],S:['서포터','#e85fa5'],C:['컨트롤러','#18b08a'],D:['대미지 딜러','#f08a1c'],M:['저격수','#2ea0e6'],R:['투척수','#b48a1e']};
const RAW=D.brawlers,HARD3=D.hard3,HARD2=D.hard2;
const B=RAW.split('|').map(s=>{const[en,ko,c,t,wr,u]=s.split(',');return{en,ko,c,t,wr:+wr,u:+u,e:HARD3.includes(en)?3:HARD2.includes(en)?2:1}});
const BY=Object.fromEntries(B.map(b=>[b.en,b]));
const pairs=s=>Object.fromEntries(s.split('|').map(x=>{const i=x.lastIndexOf(' ');return[x.slice(0,i),+x.slice(i+1)]}));
const DM=pairs(D.dm),BS=pairs(D.bs),BPL=D.bp;
const BPV={S:6,A:5,B:4,C:3,D:2,E:1,F:0},BP={};for(const k in BPL)BPL[k].split(',').forEach(n=>BP[n]=k);
const EXP={};D.experts.forEach(([v,names,src])=>names.split(',').forEach(n=>{(EXP[n]=EXP[n]||[]).push([v,src])}));
// 새 경쟁전 시즌이 시작됐는데 정리 데이터(무료 맥스 명단)가 지난 시즌 것이면 쓰지 않음 → 못 쓰는 브롤러를 추천하지 않게
const FREE_STALE=!!(MT&&MT.season&&MT.season.season&&D.season.rankedStart&&MT.season.season>D.season.rankedStart);
const FREE=new Set(FREE_STALE?[]:(D.season.freeMax||[]));
const clip=(x,a)=>Math.max(-a,Math.min(a,x));
// ===== 실시간 통계(meta.json) 덮어쓰기 =====
const LIVE=!!(MT&&MT.battles>=1500&&(MT.basis==='mythic'||!MT.basis));
const UP=s=>s.toUpperCase();
const tcase=s=>s.toLowerCase().replace(/(^|[\s-])([a-z])/g,(m,a,c)=>a+c.toUpperCase());
const BYU=Object.fromEntries(B.map(b=>[UP(b.en),b]));
const VS={},WT={};
if(LIVE){
 MT.all.forEach(([n,g,w])=>{let b=BYU[n];if(!b){b={en:tcase(n),ko:tcase(n),c:'D',t:'-',wr:50,u:0,e:2,nw:true};B.push(b);BY[b.en]=b;BYU[n]=b}
  b.lg=g;b.lw=w;b.lwr=(w+25)/(g+50)*100;b.lpr=g/(MT.battles*2)*100});
 MT.vs.forEach(([a,o,g,w])=>VS[a+'|'+o]=[g,w]);
 MT.wt.forEach(([a,o,g,w])=>WT[a+'|'+o]=[g,w]);
 const ps=B.filter(b=>b.lg).sort((x,y)=>y.lpr-x.lpr),cut=[['S',.05],['A',.15],['B',.3],['C',.5],['D',.7],['E',.85],['F',1]];
 ps.forEach((b,i)=>{const q=(i+1)/ps.length;b.lpk=cut.find(c=>q<=c[1])[0]});
}
B.forEach(b=>{
 const ex=EXP[b.en];
 if(LIVE){
  const hw=b.lg?+b.lwr.toFixed(1):50,pk=b.lpk;
  const parts=[[clip((hw-50)/2.5,3),.45]];
  if(pk)parts.push([(BPV[pk]-3)/1.5,.3]);
  if(ex)parts.push([ex.reduce((a,x)=>a+x[0],0)/ex.length,.25]);
  const tw=parts.reduce((a,p)=>a+p[1],0);
  b.m=parts.reduce((a,p)=>a+p[0]*p[1],0)/tw;
  b.hw=hw;b.pk=pk||'-';b.bs=null;b.ex=ex||[];
  b.spec=hw>=53&&(!pk||BPV[pk]<=3);
  b.trap=b.u>=8&&hw<48.5&&(!pk||BPV[pk]<=4)&&!(ex&&ex.some(x=>x[0]>=1));
  return;
 }
 const hw=DM[b.en]??b.wr,pk=BP[b.en],bs=BS[b.en];
 const parts=[[clip((hw-50)/2.5,3),.35],[clip((b.wr-50)/2.5,3),.1]];
 if(pk)parts.push([(BPV[pk]-3)/1.5,.25]);
 if(bs!=null)parts.push([clip((bs-50)/22,3),.15]);
 if(ex)parts.push([ex.reduce((a,x)=>a+x[0],0)/ex.length,.15]);
 const tw=parts.reduce((a,p)=>a+p[1],0);
 b.m=parts.reduce((a,p)=>a+p[0]*p[1],0)/tw;
 b.hw=hw;b.pk=pk||'-';b.bs=bs;b.ex=ex||[];
 b.spec=hw>=53&&(!pk||BPV[pk]<=3);
 b.trap=b.u>=8&&hw<48.5&&(!pk||BPV[pk]<=4)&&!(ex&&ex.some(x=>x[0]>=1));
});
function rankMeta(){const s=B.slice().sort((a,c)=>c.m-a.m),cut=[['S+',6],['S',12],['A',22],['B',25],['C',25]];let i=0;
 for(const[t,n]of cut)for(let k=0;k<n&&i<s.length;k++,i++)s[i].mt=t;for(;i<s.length;i++)s[i].mt='D';
 s.forEach((b,i)=>b.mr=i+1);}

const MODE={ko:'녹아웃',bb:'브롤 볼',bo:'바운티',he:'하이스트',hz:'핫 존',gg:'젬 그랩'};
const MKO=Object.fromEntries(D.maps.map(m=>[m.n,m.ko]));
const mname=m=>MKO[m.n]?`${MKO[m.n]} (${m.n})`:m.n;
const TRK={open:'탁 트임',walls:'벽 많음',bush:'수풀',water:'물·강',lanes:'라인 분리'};
let MAPS=D.maps;
const GEN={gg:'젬 운반 1명이 가운데 광산 뒤를 지키고, 2명이 좌우 라인을 잡아.',bb:'공을 넣을 1명, 수비 1명, 라인을 이길 1명으로 나눠.',ko:'장거리 2명과 유연한 1명으로 가고, 먼저 한 명을 끊는 쪽이 유리해.',hz:'존을 잡을 광역 2명과 상대를 받아칠 1명으로 가.',he:'금고에 딜을 넣을 1~2명과 수비 1명으로 나눠.',bo:'장거리 위주로 가고, 앞서면 무리하지 말고 안 죽는 게 1순위야.'};
if(LIVE){
 const byN=Object.fromEntries(D.maps.map(m=>[m.n,m])),ord=['gg','bb','ko','hz','he','bo'];
 const cur=MT.maps.filter(m=>m.recent>=20&&ord.includes(m.mode));
 if(cur.length>=12)MAPS=cur.sort((a,b)=>ord.indexOf(a.mode)-ord.indexOf(b.mode)||b.battles-a.battles).map(m=>{
  const top=m.b.filter(x=>x[1]>=150).map(([n,g,w])=>[BYU[n]?BYU[n].en:tcase(n),+((w+10)/(g+20)*100).toFixed(1),g]).sort((a,b)=>b[1]-a[1]).slice(0,5);
  const base=byN[m.map];
  const bw=Object.fromEntries(m.b.map(([n,g,w])=>[BYU[n]?BYU[n].en:tcase(n),[g,w]]));
  return base?{...base,top,bw,img:m.img,live:m.battles}:{n:m.map,ko:'',m:m.mode,tr:[],top,bw,img:m.img,live:m.battles,g:{conf:'낮음',sum:'새로 경쟁전에 들어온 맵이라 지형 공략은 아직 정리하지 못했어. 실측 승률을 위주로 봐. '+GEN[m.mode],plan:[['왼쪽','라인 견제','자기 라인을 지키면서 상대 위치를 확인해.'],['가운데','앵커','가장 안 죽는 브롤러가 가운데에서 양쪽을 지원해.'],['오른쪽','라인 견제','왼쪽과 같이 라인을 지켜.']],keys:['공략 데이터가 쌓이면 업데이트돼.'],picks:top.slice(0,3).map(x=>x[0]),avoid:[],feats:[],obj:[],marks:[],routes:[[1,[[22,125],[22,90]]],[2,[[50,125],[50,90]]],[3,[[78,125],[78,90]]]]}};
 });
}
// 모드 전용 판정: 맵 상위권이 1~2개 모드에만 몰려 있고 고수 픽률이 낮으면 종합 점수를 깎음
{const MM={};MAPS.forEach(m=>m.top.forEach(([n])=>{(MM[n]=MM[n]||new Set()).add(m.m)}));
 B.forEach(b=>{const k=MM[b.en];b.modes=k?[...k]:[];b.monly=b.hw>=53&&k&&k.size<=2&&BPV[b.pk]!=null&&BPV[b.pk]<=4;if(b.monly){b.m-=.55;b.spec=false}})}
rankMeta();
// ===== 승률 모델: 신화 이상 실전 데이터로 '이 픽을 넣으면 팀 승률이 얼마나 되나'를 로짓 단위로 더해 계산 =====
// 맵 승률은 판 수가 적을수록 모드 승률 → 전체 승률 쪽으로 당겨서(계층 보정) 우연히 튄 숫자를 믿지 않음.
// 상성·시너지는 '두 브롤러 평소 실력으로 기대되는 승률'과의 차이만 씀. 그래서 원래 센 브롤러가 이긴 걸 상성으로 착각하지 않음.
const lg=p=>Math.log(p/(1-p)),sg=x=>1/(1+Math.exp(-x));
const MD={on:false};
if(LIVE){
 MD.on=true;
 // 판 수가 적은 브롤러는 장인만 골라서 승률이 부풀기 쉬움 → 전문가·종합 티어를 사전값으로 두고 500판 무게로 당김
 const P0={};MT.all.forEach(([n,g,w])=>{const b=BYU[n],pr=sg(b?(45-(b.mr||45))/45*.1:0);P0[n]=(w+500*pr)/(g+500)});
 const p0=b=>P0[UP(b.en)]??.5;MD.p0=p0;
 const MA={};MT.maps.forEach(m=>{const A=MA[m.mode]||(MA[m.mode]={});m.b.forEach(([n,g,w])=>{const v=A[n]||(A[n]=[0,0]);v[0]+=g;v[1]+=w})});
 MD.S=MAPS.map(M=>{const A=MA[M.m]||{},bw=M.bw||{},vals=Object.values(bw),tot=vals.reduce((a,v)=>a+v[0],0),avg=vals.length?tot/vals.length:0,o={};
  B.forEach(b=>{const q0=p0(b),mv=A[UP(b.en)]||[0,0],pm=(mv[1]+250*q0)/(mv[0]+250),v=bw[b.en]||[0,0],pp=(v[1]+90*pm)/(v[0]+90);
   // 표본이 적으면 불확실한 만큼 깎음(보수적 추정): 증명된 픽을 우대
   const ga=(MT.all.find(x=>x[0]===UP(b.en))||[0,0])[1],ne=v[0]+.25*mv[0]+.05*ga+40,sd=Math.sqrt(pp*(1-pp)/ne),pl=Math.max(.3,pp-sd);
   o[b.en]={s:lg(pl),m:lg(pp),pp,pm,g:v[0],ne:ne-40,pop:avg?Math.log((v[0]+5)/(avg+5)):0}});return o});
 const cache={};
 // 데이터가 없거나 적으면 역할 상성표(전문가 상식)를 사전값으로 씀 → 판 수 적은 브롤러가 '카운터 없음'으로 과대평가되지 않게
 MD.c=(b,o)=>{const k=b.en+'>'+o.en;if(k in cache)return cache[k];const v=VS[UP(b.en)+'|'+UP(o.en)]||[0,0],e=lg(p0(b))-lg(p0(o)),pr=e+((MX[b.c]||{})[o.c]||0)*.03;return cache[k]=lg((v[1]+70*sg(pr))/(v[0]+70))-e};
 // 양쪽 기록을 합쳐 대칭으로: 같은 판이 b 기준·o 기준으로 두 번 다른 값으로 들어가지 않게
 // 숫자 배열 캐시(저사양 PC에서 문자열 키 만드는 비용을 줄임)
 B.forEach((b,i)=>b.i=i);const NB=B.length,CSM=new Float64Array(NB*NB).fill(NaN);
 MD.cs=(b,o)=>{const k=b.i*NB+o.i,c=CSM[k];if(c===c)return c;const v=(MD.c(b,o)-MD.c(o,b))/2;CSM[o.i*NB+b.i]=-v;return CSM[k]=v};
 MD.n=(b,o)=>(VS[UP(b.en)+'|'+UP(o.en)]||[0])[0]; // 상성 표본 판 수
 // 블라인드 맵 가치: '좋은 상성일 때만 꺼내서 생긴 승률'을 뺌. 이 맵의 평균 상대 분포(w_M)를 만났다고 가정한 승률로 다시 계산
 // V_blind = V + Σ_o w_M(o)·Ĉ(b,o) − Σ_o f_b(o)·Ĉ(b,o)  (f_b = b가 실제로 만난 상대 비율)
 const VB={};
 MD.vb=(b,mi)=>{const C=VB[mi]||(VB[mi]={});if(b.en in C)return C[b.en];const st=MD.S[mi][b.en],bw=MAPS[mi].bw||{};
  let tw=0,sw=0,tf=0,sf=0;const ub=UP(b.en);
  for(const o of B){if(o===b)continue;const c=MD.cs(b,o),w=(bw[o.en]||[0])[0],f=(VS[ub+'|'+UP(o.en)]||[0])[0];tw+=w;sw+=w*c;tf+=f;sf+=f*c}
  const d=tw&&tf>=200?sw/tw-sf/tf:0;st.vd=d;return C[b.en]=st.s+d};
 MD.y=(a,b)=>{const k=a.en+'+'+b.en;if(k in cache)return cache[k];const v=WT[[UP(a.en),UP(b.en)].sort().join('|')],e=lg(p0(a))+lg(p0(b));return cache[k]=v?lg((v[1]+100*sg(e))/(v[0]+100))-e:0};
 // ===== 예측 모델(판 하나하나로 6명을 동시에 학습한 값)이 있으면 세기·상성·시너지를 그걸로 바꿈 =====
 // 같은 팀원·상대 영향이 분리된 값이라 '좋은 팀원 덕에 승률이 높아 보이는' 착시가 없어. 랭크 구간(MT.band)별 보정도 들어가 있어.
 const MP=MT.model&&MT.model.params;
 if(MP&&MT.model.trainN>=20000){
  MD.model=true;MD.band=MT.band||'myth';MD.eval=MT.model.eval||null;
  const bm=MP.band[MD.band]||{},SY={},CT={};
  MP.syn.forEach(([a,b,v])=>{SY[a+'|'+b]=v;SY[b+'|'+a]=v});
  MP.ctr.forEach(([a,b,v])=>{CT[a+'|'+b]=v;CT[b+'|'+a]=-v});
  const fm=(b,M)=>{const n=UP(b.en);return(MP.main[n]||0)+(bm[n]||0)+((MP.mode[M.m]||{})[n]||0)+((MP.map[M.m+'|'+M.n]||{})[n]||0)};
  MD.p0=b=>sg((MP.main[UP(b.en)]||0)+(bm[UP(b.en)]||0));
  // 판이 거의 없는 브롤러는 모델 값도 0 근처라 '평균'으로 보임 → 표본 적으면 기존처럼 살짝 깎음
  MAPS.forEach((M,mi)=>{for(const b of B){const st=MD.S[mi][b.en],f=fm(b,M),unc=Math.min(.15,1.5/Math.sqrt((st.ne||0)+20));st.m=f;st.s=f-unc;st.mf=f}});
  MD.c=(b,o)=>CT[UP(b.en)+'|'+UP(o.en)]||0;
  B.forEach(b=>{});for(let i=0;i<CSM.length;i++)CSM[i]=NaN;
  MD.y=(a,b)=>SY[UP(a.en)+'|'+UP(b.en)]||0;
 }
}
const pp=x=>(x>=0?'+':'')+(x*25).toFixed(1)+'%p';
// ===== 전문가 상식: 브롤러별 '무엇을 잘 잡나' (공략 영상·가이드·커뮤니티에서 공통으로 말하는 것) =====
// AT 탱커 잡기(퍼센트 대미지·근접 폭딜·둔화·넉백·빙결) / AA 어쌔신 막기(근접 폭딜·넉백·소환수·둔화)
// AR 원거리(투척수·저격수)에 파고들기 / WB 벽 부수기(투척수 상대로 유리)
const TAG={AT:'Colette:2,Shelly:2,Willow:2,Lou:1.5,Otis:1.5,Emz:1,Spike:1,Gale:1,Bull:1,Chester:1,Charlie:1,Cordelius:1,Kenji:1,Clancy:1,Barley:1,Squeak:1,Crow:1,Moe:1,R-T:1,Belle:1,Jessie:1,Penny:1,Nita:1,Bo:1,Tick:1,Amber:1,Surge:.5,Mr. P:.5',
 AA:'Shelly:2,Bull:1.5,Gale:1.5,Emz:1.5,Mr. P:1.5,Otis:1,Lou:1,Jessie:1,Penny:1,Nita:1,Squeak:1,Bea:1,Tara:1,Rosa:1,Frank:1,El Primo:1,Bo:1,Spike:1,Belle:1,Gus:1,Willow:1,Charlie:1,Doug:1,Tick:1,Hank:1,Sprout:1,Gene:1,Gray:1,Jacky:1',
 AR:'Mortis:2,Fang:2,Mico:2,Darryl:1.5,Edgar:1.5,Stu:1.5,Kenji:1.5,Melodie:1.5,Leon:1.5,Buzz:1.5,Lily:1.5,Cordelius:1.5,Shade:1.5,Kaze:1.5,Alli:1.5,Starr Nova:1.5,Nori:1.5,Bibi:1,El Primo:1,Bull:1,Crow:1,Sam:1,Gigi:1,Ash:1,Draco:1,Bonnie:1,Max:.5,Frank:.5',
 WB:'Colt:1.5,Brock:1.5,Dynamike:1.5,Bull:1,Frank:1,El Primo:1,Darryl:1,Jacky:1,Meg:1,Hank:1,Shelly:.5'};
const TG={};for(const k in TAG)for(const x of TAG[k].split(',')){const[n,v]=x.split(':');(TG[n]=TG[n]||{})[k]=+v}
const tg=(b,k)=>(TG[b.en]||{})[k]||0;
// 상대에 X 역할이 한 명 있을 때 b가 얻는 이득(로짓). 상식 기반 사전값
function kX(b,X){const t=k=>tg(b,k);
 if(X==='T')return t('AT')*.06;
 if(X==='A')return t('AA')*.04-('MR'.includes(b.c)&&!t('AA')?.03:0);
 if(X==='R')return t('AR')*.04+t('WB')*.03;
 if(X==='M')return t('AR')*.03;return 0}
const kpair=(b,o)=>'TARM'.includes(o.c)?kX(b,o.c):0;
// 상대 조합 효과: 실제 데이터(상대에 그 역할이 k명일 때 승률)를 상식 사전값 쪽으로 당겨서 씀
const EC={};if(LIVE&&MT.ec)MT.ec.forEach(([n,xk,g,w])=>{EC[n+'|'+xk]=[g,w]});
const XN={T:'탱커',A:'어쌔신',R:'투척수',M:'저격수'};
function compTerm(b,opp,out){let t=0;if(!MD.on)return 0;const q=MD.p0(b);
 for(const X of 'TARM'){const k=opp.filter(o=>o.c===X).length;if(!k)continue;
  const prior=k*kX(b,X)*(k>=2?1.25:1),v=EC[UP(b.en)+'|'+X+k],e=v?lg((v[1]+50*sg(lg(q)+prior))/(v[0]+50))-lg(q):prior;
  t+=e;if(out)out.push([X,k,e])}
 return t} // 로짓 차이 → 대략 %p (50% 근처에서 1로짓≈25%p)
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const wa=s=>{const c=s.charCodeAt(s.length-1)-44032;return c>=0&&c<11172&&c%28?'과':'와'};
// 두 팀 전체로 본 예상 승률(아직 안 고른 칸은 평균 브롤러로 가정)
function teamWP(ours,theirs,mi,adj=0){let t=-adj;const st=MD.S[mi];
 for(const u of ours)t+=st[u.en].m;for(const e of theirs)t-=st[e.en].m;
 for(const u of ours)for(const e of theirs)t+=(MD.c(u,e)-MD.c(e,u))/2;
 for(const u of ours)t+=compTerm(u,theirs);for(const e of theirs)t-=compTerm(e,ours);
 for(let i=0;i<ours.length;i++)for(let j=i+1;j<ours.length;j++)t+=MD.y(ours[i],ours[j]);
 for(let i=0;i<theirs.length;i++)for(let j=i+1;j<theirs.length;j++)t-=MD.y(theirs[i],theirs[j]);
 return sg(t*(MD.model?1:.7))} // 모델이 있으면 학습에서 확률이 맞춰져 있어서 그대로, 없으면 0.7로 확신을 줄이는 보정
function strength(b,mi){const st=MD.S[mi][b.en];return st.s+clamp(st.pop,-2,2)*.09+clamp((45-(b.mr||45))/45,-1,1)*.12} // 실전 승률 + 고수들 픽 빈도(얼마나 믿고 고르나) + 전문가 종합 티어
let PEN=0;
// 선픽 안정성 계수 (검증 목표에 맞춰 조정: tools/check.mjs)
const LAM1=.6,LAM2=.08,THR=.16,ASN=.08; // THR: 4%p ≈ 로짓 0.16
const STRB=(b,mi,blind)=>strength(b,mi)+(blind?MD.vb(b,mi)-MD.S[mi][b.en].s:0);
// 이 맵에서 상대가 꺼낼 만한 브롤러: [브롤러, 맵 가치, 12번째로 센 브롤러 값]
let OPK='',OPV=null;
function oppPool(mi,U,blind){const key=mi+'|'+blind+'|'+[...U].join(',');if(key===OPK)return OPV;OPK=key;const arr=B.filter(o=>!U.has(o.en)).map(o=>[o,STRB(o,mi,blind)]).sort((x,y)=>y[1]-x[1]),v12=(arr[Math.min(11,arr.length-1)]||[0,0])[1];
 return OPV=arr.map(([o,v])=>[o,v,v12])}
// 나를 잡는 정도: 대칭 상성 + 역할 상식(탱커 잡기·원거리 파고들기 등)
let THM=null;
const threat=(b,o)=>{if(!THM)THM=new Float64Array(B.length*B.length).fill(NaN);const k=b.i*B.length+o.i,c=THM[k];if(c===c)return c;return THM[k]=-(MD.cs(b,o)+kpair(b,o)-kpair(o,b))};
// 선픽 안정성 S_first: 남은 상대 픽 r개가 나를 가장 잘 잡는 픽이라고 보고 위험을 더함 + 쓸 만한 카운터 수
// 상대가 실제로 꺼낼 확률 v(o)는 '그 맵 가치 + 나를 잡는 이득'으로 계산: 맵에선 평범해도 나를 크게 잡으면 꺼냄
function stab(b,mi,rem,U,blind){const pool=oppPool(mi,U,blind).filter(([o])=>o!==b);
 const t=pool.map(([o,v,v12])=>{const k=threat(b,o);return[o,sg((v+.5*Math.max(0,k)-v12)/.05),k]});
 const worst=t.filter(x=>x[2]>0).sort((x,y)=>y[1]*y[2]-x[1]*x[2]).slice(0,rem);
 const ctr=t.filter(x=>x[1]>=.5&&x[2]>THR).sort((x,y)=>y[2]-x[2]);
 const nc=ctr.length;
 let pen=LAM1*worst.reduce((a,x)=>a+x[1]*x[2],0)+LAM2*Math.log(1+nc)*(rem/3);
 if(b.c==='A')pen+=ASN*rem; // 어쌔신은 정보 없이 꺼내면 손해라는 전문가 공통 의견(사전값)
 return{pen,nc,ctr,worst}}
function countersOf(b,mi){return stab(b,mi,3,new Set(),true).ctr.map(x=>x[0])}
// 신뢰도: 그 맵 유효 표본 n_eff = 맵 판수 + 0.25×모드 판수 + 0.05×전체 판수
const confOf=st=>st.ne>=300?['높음','g']:st.ne>=100?['보통','']:['낮음(참고만)','r'];
const pct=p=>(p*100).toFixed(1)+'%';
const fmt=n=>String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g,','); // toLocaleString보다 훨씬 빠름
function score2(b,side,isMe){PEN=0;
 const mi=S.map,M=MAPS[mi],st=MD.S[mi][b.en],R=[],P=[];
 const mine=(side==='u'?S.up:S.ep).filter(Boolean).map(n=>BY[n]);
 const opp=(side==='u'?S.ep:S.up).filter(Boolean).map(n=>BY[n]);
 const U=used(),rem=remAfter(side),blind=!mine.length&&!opp.length; // 아무도 안 고른 첫 픽 = 블라인드
 // 1) 맵 가치 V (첫 픽은 블라인드 승률)
 let s=STRB(b,mi,blind);
 const vTxt=st.g>=30?`이 맵 신화+ ${blind&&Math.abs(st.vd||0)>=.01?'블라인드 ':''}승률 ${pct(blind?sg(lg(st.pp)+(st.vd||0)):st.pp)} (${fmt(st.g)}판)`:`${MODE[M.m]} 승률 ${pct(st.pm)} (이 맵 표본 적음)`;
 P.push(['V',s-STRB(B[0],mi,false)*0,vTxt]);
 if(st.g>=30){const d=st.pp-.5;if(d<=-.02)R.push([`이 맵 승률 ${pct(st.pp)}로 약함`,'r'])}
 if(st.pop>=1)R.push(['고수들이 이 맵에서 자주 고름','g']);
 // 2) 이미 나온 상대와의 상성 (막픽 1.3배) + 상대 조합 효과
 const last=opp.length===3?1.3:1,good=[],bad=[];
 const ct=[];let k=compTerm(b,opp,ct)*last;
 for(const[X,n,e]of ct){if(e>=.06)R.push([`상대 ${XN[X]} ${n}명 상대로 강함 ${pp(e)}`,'g']);else if(e<=-.06)R.push([`상대 ${XN[X]} ${n}명에게 약함 ${pp(e)}`,'r'])}
 for(const o of opp){const c=MD.cs(b,o),n=MD.n(b,o);k+=c*last;if(n<40)continue;const est=n<100?' (추정)':'';if(c>=.06)good.push([o.ko,c,est]);if(c<=-.06)bad.push([o.ko,c,est])}
 good.sort((x,y)=>y[1]-x[1]);bad.sort((x,y)=>x[1]-y[1]);
 if(bad.length)R.push([bad.slice(0,2).map(x=>`${x[0]} 상대 ${pp(x[1])}${x[2]}`).join(', '),'r']);
 s+=k;if(opp.length)P.push(['K',k,good.length?`${good.slice(0,2).map(x=>x[0]).join('·')} 상대로 ${pp(good.slice(0,2).reduce((a,x)=>a+x[1],0))}${good[0][2]}${last>1?' · 막픽 카운터':''}`:k>=.06?`상대 조합 상대로 ${pp(k)}`:'']);
 // 3) 우리 팀과의 시너지
 let y=0;const gy=[];for(const m of mine){const v=MD.y(b,m);y+=v;if(v>=.06)gy.push([m.ko,v]);else if(v<=-.08)R.push([`${m.ko}${wa(m.ko)} 궁합 나쁨 ${pp(v)}`,'r'])}
 s+=y;if(mine.length)P.push(['Y',y,gy.length?`${gy[0][0]}${wa(gy[0][0])} 시너지 ${pp(gy[0][1])}`:'']);
 // 4) 선픽 안정성: 남은 상대 픽이 나를 카운터할 위험
 let nc=0;
 if(rem>0){const z=stab(b,mi,rem,U,blind);nc=z.nc;PEN=z.pen;s-=z.pen;
  const lbl=blind?'선픽':'먼저 고르면';
  const risk=z.worst.filter(x=>x[1]*x[2]>=.06);
  if(risk.length)R.push([`${lbl} ${risk.slice(0,2).map(x=>x[0].ko).join('·')}에게 카운터 위험`,'r']);
  P.push(['S',-z.pen,!risk.length&&nc<=1?`${nc?'쓸 만한 카운터 1명뿐이라':'쓸 만한 카운터가 없어서'} ${blind?'선픽해도':'지금 꺼내도'} 안전`:'']);
  if(rem>=2&&(nc>=4||b.c==='A'))R.unshift(['후픽용','r']);}
 // 4-2) 뺏기 픽: 상대가 아직 고를 차례가 남았고, 이 브롤러를 상대가 가져가면 우리 팀(이미 고른 픽)을 크게 잡는 경우 → 우리가 먼저 가져가는 가치
 if(rem>0&&mine.length){let dn=0;const hit=[];for(const m of mine){const t=threat(m,b);if(t>.06){dn+=t;hit.push(m.ko)}}
  if(dn>0){const v=Math.min(.12,dn*.35);s+=v;P.push(['D',v,`${hit.slice(0,2).join('·')}의 카운터라 상대가 가져가기 전에 뺏는 픽`]);if(v>=.04)R.push(['뺏기 픽','g'])}}
 // 5) 조합 기본기(데이터가 다 못 잡는 부분만 약하게)
 const cs=mine.map(x=>x.c);
 if(mine.length&&!cs.some(c=>c==='T'||c==='A')&&['bb','hz','gg','he'].includes(M.m)&&(b.c==='T'||b.c==='A')){s+=.04;R.push(['팀에 앞라인이 없음','g'])}
 if(mine.length&&!cs.some(c=>'MCD'.includes(c))&&'MCD'.includes(b.c)){s+=.04;R.push(['팀에 원거리가 없음','g'])}
 const dup=cs.filter(c=>c===b.c).length,dupOk=b.c==='M'&&(M.m==='ko'||M.m==='bo')&&dup===1;if(dup&&!dupOk){s-=.04*dup;R.push([CLS[b.c][0]+' 겹침','r'])}
 if(S.rank==='low'){s+=b.e===1?.04:b.e===3?-.05:0;if(b.e===1)R.push(['다루기 쉬움','g']);if(b.e===3)R.push(['손이 많이 감','r'])}
 // 6) 내 계정 숙련도: 주력·트로피 보너스는 합쳐서 최대 +1.5%p(로짓 0.06)로 묶어 맵에 안 맞는 주력이 위로 올라오지 않게
 if(isMe){let a=0;const tr=(ACC.b[b.en]||{}).tr||0;
  if(fav(b.en)){a+=.04;R.unshift(['★ 내 주력','g'])}
  if(tr>=700){a+=tr>=1000?.04:.025;R.unshift([`손에 익음 (트로피 ${tr})`,'g'])}else if(hasAcc()&&tr>0&&tr<250){a-=.02;R.push([`거의 안 써봄 (트로피 ${tr})`,'r'])}
  s+=Math.min(.06,a)}
 // 근거 한 줄: 점수에 가장 크게 기여한 부품 1~2개
 const why=P.filter(x=>x[2]).sort((x,y)=>(x[0]==='V'?-1:0)-(y[0]==='V'?-1:0)||y[1]-x[1]);
 const line=(opp.length===3||(opp.length&&good.length))?why.filter(x=>x[0]!=='V').concat(why.filter(x=>x[0]==='V')).slice(0,2):why.slice(0,2);
 return{s,R,why:line.map(x=>x[2]).join(' · '),conf:confOf(st),ne:st.ne,nc,first:blind,wp:teamWP([...mine,b],opp,mi,PEN-(strength(b,mi)-st.m))};
}
// 추천 목록: 쓸 수 있는 브롤러만(내 차례 + 계정 연동이면 파워 11 이상), 안전장치 적용
function recList(side,isMe){const U=used(),pool=B.filter(b=>!U.has(b.en)),accOn=S.own&&hasAcc();let p=pool,weak=[];
 if(isMe&&accOn){p=pool.filter(b=>usable(b.en));weak=pool.filter(b=>!usable(b.en)).map(b=>({b,...score(b,side,true)})).sort((x,y)=>y.s-x.s)}
 let list=p.map(b=>({b,...score(b,side,isMe)})).sort((x,y)=>y.s-x.s);
 if(MD.on){const bad=list.slice(0,3).filter(x=>x.first&&x.nc>=5);if(bad.length){list=list.filter(x=>!bad.includes(x));list.splice(3,0,...bad)}}
 list.weak=weak;return list}
// 밴 위협도 T_ban = P_opp(b)·(V_blind(b) − V_12)⁺ + μ·Σ_우리 예정 픽 b가 그 픽을 잡는 정도 + ν·프로 밴율(b)
const PROB=D.proBans||{},MU=.8,NU=.05;
function banScore2(b,myTop,mineBan){
 const mi=S.map,st=MD.S[mi][b.en],R=[],U=used();
 const arr=oppPool(mi,U,true),v12=arr.length?arr[0][2]:0,rk=arr.findIndex(x=>x[0]===b),vb=STRB(b,mi,true);
 // P_opp: 상대가 실제로 b를 가져갈 확률. 밴하는 팀이 이어서 선픽이면 1위는 직접 가져가면 되니까 낮게
 const banTeamFirst=mineBan===false?!S.first:S.first;let P=1;
 if(banTeamFirst&&S.rank!=='mid'){if(rk===0)P=.35;else if(rk===1)P=.85}
 let s=P*Math.max(0,vb-v12);
 if(st.g>=30&&st.pp>=.52)R.push([`이 맵 신화+ 승률 ${pct(st.pp)}`,'r']);
 if(P<1&&rk===0)R.push(['우리가 선픽이라 밴보다 직접 가져가도 됨','g']);
 if(st.pop>=1)R.push(['이 맵에서 많이 나옴','r']);
 // 우리 예정 픽: 계정 기준 추천(myTop)이 있으면 그것, 없으면 이 맵 블라인드 상위 3명
 const plan=(myTop&&myTop.length?myTop:arr.filter(x=>x[0]!==b).slice(0,3).map(x=>x[0])).map(t=>[t,.8]);
 const tg=[...plan,...(mineBan===false?S.ep:S.up).filter(Boolean).map(n=>[BY[n],1])];
 const hit=[];let sk=0,mk=0;for(const[t,wgt]of tg){if(t===b)continue;const k=threat(t,b);if(k>=.05){sk+=k*wgt;mk=Math.max(mk,k);hit.push([t.ko,k])}}
 s+=MU*sk*sg((vb+.5*mk-v12)/.05); // 상대가 실제로 꺼낼 만해야 위협: 맵 가치 + 우리 픽을 잡는 이득
 if(hit.length)R.push([hit.sort((x,y)=>y[1]-x[1]).slice(0,2).map(x=>`${x[0]} 카운터 ${pp(x[1])}`).join(', '),'r']);
 const pb=+PROB[b.en]||0;s+=NU*pb;if(pb>=.25)R.push([`프로 경기 밴 ${Math.round(pb*100)}%`,'r']);
 if(myTop&&myTop.includes(b)){s-=1;R.unshift(['내가 쓸 픽이라 밴 아까움','g'])}
 const why=[hit.length?`우리 예정 픽 ${hit.slice(0,2).map(x=>x[0]).join('·')}을 잡음`:'',vb>v12?`이 맵 블라인드 승률 ${pct(sg(lg(st.pp)+(st.vd||0)))} (${fmt(st.g)}판)`:''].filter(Boolean).slice(0,2).join(' · ');
 return{s,R,why,conf:confOf(st),wp:sg(st.s)};
}
// ===== 시즌 티어표(종합 메타) 다시 계산 =====
// 단순 승률·사용률이 아니라 '지금 경쟁전 맵 24개에서 얼마나 자주, 얼마나 확실하게 상위 픽이 되나'로 매김.
// 맵마다 12번째로 센 브롤러를 기준선으로 두고 그보다 얼마나 센지 합산 → 맵 몇 개에서만 반짝하는 브롤러는 덜, 여러 맵에서 꾸준히 센 브롤러는 더.
// 맵 세기는 표본 적으면 깎은 보수적 승률 + 고수들이 그 맵에서 실제로 고르는 빈도. 그다음 전문가 티어표·SeeMeta 전체 랭크 승률로 교차 확인.
if(MD.on){
 const nM=MAPS.length,val={},top={};B.forEach(b=>{val[b.en]=0;top[b.en]=0});
 MAPS.forEach((M,mi)=>{const arr=B.map(b=>{const st=MD.S[mi][b.en];return[b,st.s+clamp(st.pop,-2,2)*.09]}).sort((x,y)=>y[1]-x[1]),repl=arr[Math.min(11,arr.length-1)][1];
  arr.forEach(([b,d],i)=>{val[b.en]+=Math.max(0,d-repl);if(i<5)top[b.en]++})});
 const ds=B.map(b=>val[b.en]/nM),mu=ds.reduce((a,x)=>a+x,0)/ds.length,sd=Math.sqrt(ds.reduce((a,x)=>a+(x-mu)**2,0)/ds.length)||1;
 B.forEach(b=>{const dz=(val[b.en]/nM-mu)/sd,ex=EXP[b.en],parts=[[clamp(dz,-2,3),.65]];
  if(ex&&ex.length)parts.push([ex.reduce((a,x)=>a+x[0],0)/ex.length/1.2,.25]);
  if(b.wr&&b.u)parts.push([clamp((b.wr-50)/2.5,-2,3),.1]);
  const tw=parts.reduce((a,p)=>a+p[1],0);b.m=parts.reduce((a,p)=>a+p[0]*p[1],0)/tw;
  b.topMaps=top[b.en];b.mapVal=val[b.en]/nM;b.monly=false;
  b.spec=b.topMaps>=3&&BPV[b.lpk]!=null&&BPV[b.lpk]<=3;b.trap=(b.u||0)>=8&&b.lg>=300&&b.lwr<48.5});
 rankMeta();
}
const score=(b,side,isMe)=>MD.on?score2(b,side,isMe):scoreH(b,side,isMe);
const banScore=(b,myTop,mineBan)=>MD.on?banScore2(b,myTop,mineBan):banScoreH(b,myTop);
// class vs class (row attacker)
const K='TASCDMR';
const MXs={T:'0 1 0 -1 -1 1 0',A:'-1 0 1 -1 0 1 1',S:'0 -1 0 0 1 0 0',C:'1 1 0 0 0 -1 -1',D:'1 0 0 0 0 -1 0',M:'1 -1 1 1 1 0 1',R:'1 -1 0 1 0 -1 0'};
const MX={};for(const r in MXs){const v=MXs[r].split(' ').map(Number);MX[r]={};[...K].forEach((c,i)=>MX[r][c]=v[i])}
function mx(b,o){if(LIVE){const v=VS[UP(b.en)+'|'+UP(o.en)];if(v&&v[0]>=40)return clip(((v[1]+10)/(v[0]+20)*100-(b.lwr||50))/3,2)}return MX[b.c][o.c]}
const SYNC={'S|T':.6,'S|A':.6,'R|T':.6,'M|T':.4,'C|M':.4,'A|C':.3,'C|R':.3,'D|S':.3};
function sync(a,b){return SYNC[[a.c,b.c].sort().join('|')]||0}
function syn(a,b){if(!LIVE)return sync(a,b);const k=[UP(a.en),UP(b.en)].sort().join('|'),v=WT[k];if(!v||v[0]<40)return sync(a,b);return clip(((v[1]+10)/(v[0]+20)*100-((a.lwr||50)+(b.lwr||50))/2)/4,1.5)}
const AFF={ko:{M:1.2,C:.6,A:.4,T:-.6},bb:{T:1,A:.6,C:.4,M:-.6},bo:{M:1,C:.6,R:.2,T:-.6},he:{D:1,T:.4,A:.4,S:-.4},hz:{C:1,T:.6,D:.4,M:-.4},gg:{C:.8,T:.4,D:.4,S:.2}};
const TR={open:{M:1.5,R:-1,A:-.8,T:-.5},walls:{R:1.5,T:.8,A:.4,M:-.8},bush:{A:1,T:.6,C:.4},water:{M:.6,R:.6,T:-.3},lanes:{C:.5,M:.4,D:.3}};
const SAFE={A:1.6,T:.8,R:.6};
const W={low:{o:.5,m:.6,c:.7,e:1.2},mid:{o:.6,m:.9,c:1,e:.4},myth:{o:.6,m:1.05,c:1.15,e:.2},high:{o:.6,m:1.2,c:1.25,e:0}};
const pw=n=>(ACC.b[n]||{}).p||0;
const usable=n=>pw(n)>=11||FREE.has(n);
const fav=n=>!!(ACC.b[n]||{}).f;
const hasAcc=()=>Object.values(ACC.b).some(x=>x.p>0);
const pwTxt=n=>{const p=pw(n);return FREE.has(n)?'이번 시즌 무료 맥스':p===12?'무료 맥스':p?'파워 '+p:'미보유'};
const order=()=>S.first?[['up',0],['ep',0],['ep',1],['up',1],['up',2],['ep',2]]:[['ep',0],['up',0],['up',1],['ep',1],['ep',2],['up',2]];
const banOn=()=>S.rank!=='low',ebOn=()=>S.rank==='myth'||S.rank==='high';
const used=()=>new Set([...(banOn()?S.ub:[]),...(ebOn()?S.eb:[]),...S.up,...S.ep].filter(Boolean));
function nextAct(){for(const[k,i]of order())if(!S[k][i])return[k,i];return null}
function shrink(b){return(b.wr-50)*b.u/(b.u+1.5)}
function metaV(b){return S.rank==='low'?(b.m*.6+clip((b.wr-50)/2.5,3)*.4):S.rank==='high'?(b.m*.6+clip((b.hw-50)/2.5,3)*.4):b.m}
function remAfter(side){const me=side==='u'?'up':'ep',op=side==='u'?'ep':'up',o=order();const k=o.findIndex(([kk,ii])=>kk===me&&!S[kk][ii]);if(k<0)return 0;return o.slice(k+1).filter(([kk,ii])=>kk===op&&!S[kk][ii]).length}
function scoreH(b,side,isMe){
 const M=MAPS[S.map],w=W[S.rank],R=[];
 const mine=(side==='u'?S.up:S.ep).filter(Boolean).map(n=>BY[n]);
 const opp=(side==='u'?S.ep:S.up).filter(Boolean).map(n=>BY[n]);
 let s=metaV(b)*w.o*2.4;
 if(b.trap){if(S.rank!=='low')s-=S.rank==='mid'?.5:1;R.push(['고랭크에선 약함','r'])}
 const ti=M.top.findIndex(x=>x[0]===b.en);
 const mb=M.bw&&M.bw[b.en];
 if(mb&&mb[0]>=25){const ov=b.lwr||50,mw=(mb[1]+60*ov/100)/(mb[0]+60)*100;s+=(mw-ov)*w.m*1.1+(ti>=0?.4:0);if(mw>=52.5)R.unshift([`이 맵 실전 승률 ${mw.toFixed(1)}% (${mb[0]}판)`,'g']);else if(mw<=47)R.push([`이 맵 실전 승률 ${mw.toFixed(1)}%로 약함`,'r'])}
 else if(ti>=0){const d=M.top[ti][1]-50;s+=d*w.m+1.2;R.unshift([`이 맵 승률 ${M.top[ti][1]}%`,'g'])}
 if(M.g.picks.includes(b.en)){s+=.9;R.splice(ti>=0?1:0,0,[ti>=0?'공략·통계 모두 추천':'맵 공략 추천','g'])}
 if(M.g.avoid.some(a=>AV[a]===b.c)){s-=.8;R.push(['이 맵 공략상 비추','r'])}
 const af=(AFF[M.m][b.c]||0);s+=af*.8;if(af>=.8)R.push([MODE[M.m]+' 적합','g']);
 let tb=0,tk='';for(const t of M.tr){const v=TR[t][b.c]||0;s+=v*.5;if(v>tb){tb=v;tk=t}}
 if(tb>=1)R.push([TRK[tk]+' 맵에 강함','g']);
 const nmy=opp.length,last=nmy===3?1.4:1;
 const good=[],bad=[];
 for(const o of opp){const v=mx(b,o);s+=v*w.c*last;if(v>.3)good.push(o.ko);if(v<-.3)bad.push(o.ko)}
 for(const m of mine){const v=syn(b,m);s+=v;if(v>.4)R.push([m.ko+'와 시너지 좋음','g'])}
 if(good.length)R.push([good.join('·')+' 상대로 유리','g']);
 if(bad.length)R.push([bad.join('·')+'에게 불리','r']);
 // 카운터 노출: 내 픽 뒤에 상대가 고를 픽이 몇 개 남았는지에 비례해서, 상대가 실제로 꺼낼 만한 카운터를 계산
 const rem=remAfter(side);
 if(rem>0){
  const Uu=used(),pool=B.filter(o=>o!==b&&!Uu.has(o.en)).sort((x,y)=>metaV(y)-metaV(x)).slice(0,30);
  const ws=pool.map(o=>{const c=MX[b.c][o.c],l=mx(b,o);return[o,LIVE?l*.6+c*.4:c]}).sort((x,y)=>x[1]-y[1]).slice(0,3);
  const hard=ws.filter(x=>x[1]<-.3);
  const pen=(-ws.reduce((a,x)=>a+Math.min(0,x[1]),0)*.8+(SAFE[b.c]||0))*(rem/3)*(rem===3?1.3:1)*(S.rank==='low'?.6:1);const pr=pen/(rem/3)/(rem===3?1.3:1);
  s-=pen;
  if(b.c==='A'&&rem>=2){s-=1.6*(rem/3);R.push(['어쌔신은 상대 픽을 보고 꺼내는 후픽용','r'])}
  const lbl=nmy+mine.length===0?'선픽':'먼저 고르는 픽';
  if(pr>=3)R.push([`${lbl}이면 위험: ${hard.slice(0,2).map(x=>x[0].ko).join('·')||'카운터 많음'}에게 카운터 당함`,'r']);
  else if(pr<=1.7)R.push([`${lbl}해도 카운터 걱정 적음`,'g']);
 }
 const cs=mine.map(x=>x.c);
 const front=cs.some(c=>c==='T'||c==='A'),ranged=cs.some(c=>'MCD'.includes(c));
 if(mine.length&&!front&&['bb','hz','gg','he'].includes(M.m)&&(b.c==='T'||b.c==='A')){s+=1.2;R.push(['팀에 앞라인이 없음','g'])}
 if(mine.length&&!ranged&&'MCD'.includes(b.c)){s+=1;R.push(['팀에 원거리가 없음','g'])}
 const dup=cs.filter(c=>c===b.c).length,dupOk=b.c==='M'&&(M.m==='ko'||M.m==='bo')&&dup===1;if(dup&&!dupOk){s-=dup*.9;R.push([CLS[b.c][0]+' 겹침','r'])}
 const oc=opp.map(x=>x.c),nT=oc.filter(c=>c==='T').length,nR=oc.filter(c=>c==='M'||c==='R').length;
 if(nT>=2&&'DC'.includes(b.c)){s+=.8;R.push(['상대 탱커 둘을 녹이는 픽','g'])}
 if(nR>=2&&'AT'.includes(b.c)){s+=.6;R.push(['상대 원거리 조합에 파고듦','g'])}
 if(oc.includes('A')&&'CT'.includes(b.c)&&cs.some(c=>c==='M'||c==='R')){s+=.5;R.push(['우리 원거리를 어쌔신에게서 지킴','g'])}
 s-=(b.e-1)*w.e;
 if(isMe&&fav(b.en)){s+=1.3;R.unshift(['★ 내 주력','g'])}
 if(isMe){const tr=(ACC.b[b.en]||{}).tr||0;if(tr>=700){s+=tr>=1000?.9:.6;R.unshift([`손에 익음 (트로피 ${tr})`,'g'])}else if(hasAcc()&&tr>0&&tr<250){s-=.3;R.push([`거의 안 써봄 (트로피 ${tr})`,'r'])}}
 if(S.rank==='low'&&b.e===1)R.push(['다루기 쉬움','g']);
 if(S.rank==='low'&&b.e===3)R.push(['손이 많이 감','r']);
 return{s,R};
}
function banScoreH(b,myTop){
 const M=MAPS[S.map],R=[];let s=b.m*1.6;
 if(myTop){
  if(myTop.some(x=>x.en===b.en)){s-=8;R.push(['내 추천 픽이라 밴 아까움','g'])}
  const hit=myTop.filter(x=>x.en!==b.en&&mx(b,x)>.3);
  if(hit.length){s+=hit.length*.7;R.push(['내 추천 픽 '+hit.slice(0,2).map(x=>x.ko).join('·')+' 카운터','r'])}
 }
 const ti=M.top.findIndex(x=>x[0]===b.en);
 if(ti>=0){s+=(M.top[ti][1]-50)*1.1+1.5;R.push([`이 맵 승률 ${M.top[ti][1]}%`,'r'])}
 s+=Math.min(b.u,20)*.05;if(b.u>=10)R.push([`많이 나옴 (사용률 ${b.u}%)`,'r']);
 const mine=S.up.filter(Boolean).map(n=>BY[n]);const hit=mine.filter(o=>mx(b,o)>.3).map(o=>o.ko);
 s+=hit.length*.8;if(hit.length)R.push([hit.join('·')+' 카운터','r']);
 if(b.mt==='S+')R.push(['메타 S+','r']);
 return{s,R};
}
const AV={'저격수':'M','순수 저격수':'M','순수 장거리':'M','투척수':'R','근거리 탱커':'T'};
function teamVal(side){
 const M=MAPS[S.map];const me=(side==='u'?S.up:S.ep).filter(Boolean).map(n=>BY[n]);const op=(side==='u'?S.ep:S.up).filter(Boolean).map(n=>BY[n]);
 let v=0;for(const b of me){v+=shrink(b);const t=M.top.find(x=>x[0]===b.en);if(t)v+=(t[1]-50)*.8;v+=(AFF[M.m][b.c]||0)*.6;for(const tr of M.tr)v+=(TR[tr][b.c]||0)*.4;for(const o of op)v+=mx(b,o)*.9}
 const cs=new Set(me.map(b=>b.c));v-=(me.length-cs.size)*.8;return{v,me};
}
return{FREE_STALE,bind,recList,countersOf,stab,oppPool,threat,confOf,CLS,B,BY,BYU,UP,tcase,FREE,DM,BS,BP,BPV,EXP,LIVE,VS,WT,clip,clamp,MODE,MKO,mname,TRK,MAPS,GEN,rankMeta,lg,sg,MD,pp,TG,tg,kX,kpair,EC,XN,compTerm,wa,teamWP,strength,score2,banScore2,score,banScore,MX,mx,SYNC,sync,syn,AFF,TR,SAFE,W,pw,usable,fav,hasAcc,pwTxt,order,banOn,ebOn,used,nextAct,shrink,metaV,remAfter,scoreH,banScoreH,AV,teamVal,get S(){return S},get ACC(){return ACC}};
}
const api={create};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BanpikEngine=api;
})(typeof self!=='undefined'?self:this);
