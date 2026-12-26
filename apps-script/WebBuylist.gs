// Web-only catalog, no mutations and no customer/order/ledger data.
// Deploy as a dedicated Apps Script project with read-only access, not in the X or LINE project.
// Script properties: TCG_WEB_SOURCE_ID, TCG_LEGACY_SOURCE_ID, TCG_WEB_ZIP_IDS (JSON array).
const WEB_SCHEMA = 'tcgforce-web-v1';
const WEB_GENRES = ['ポケモン','ワンピース'];
const WEB_KINDS = ['PSA10','シングル'];
const WEB_DIRECT_HOSTS = ['wsrv.nl','pbs.twimg.com','files.cardrush.media','www.cardrush-pokemon.jp','www.cardrush-op.jp'];
function webStr(v){return v===null||v===undefined?'':String(v).trim();}
function webNum(v){return typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null;}
function webBool(v){return v===true;}
function webIndex(headers,names){const out={};for(const [k,label] of Object.entries(names)){const idx=headers.indexOf(label);if(idx<0||headers.lastIndexOf(label)!==idx)throw new Error('必要な列が見つかりません');out[k]=idx;}return out;}
function webNorm(v){return webStr(v).normalize('NFKC').replace(/\s+/g,'').toUpperCase();}
function webUrl(v){
 const s=webStr(v);if(!/^https:\/\/[a-z0-9.-]+(?:\/|$)/i.test(s)||/[<>"'\s]/.test(s))return '';
 const host=s.match(/^https:\/\/([^/]+)/i)[1].toLowerCase();
 if(!WEB_DIRECT_HOSTS.includes(host))return '';
 if(host==='wsrv.nl'){
   try{const param=s.match(/[?&]url=([^&]+)/);if(!param)return '';const origin=decodeURIComponent(param[1]);if(!/^https:\/\/(?:pbs\.twimg\.com|files\.cardrush\.media|www\.cardrush-pokemon\.jp|www\.cardrush-op\.jp)\//i.test(origin))return '';}catch(e){return '';}
 }
 return s;
}
function webImage(formula,slot,common,placement,approved){
 const f=webStr(formula);
 const fixed=f.match(/^=IMAGE\("([^"]+)"/i);
 const fallback=f.match(/^=IFERROR\(IMAGE\(IF\(\$L\d+<>"",\$L\d+,IF\(\$K\d+<>"",\$K\d+,"([^"]+)"/i);
 // Only use the exact formula path when recognized; for cell-embedded images use the matched placement.
 const sources=fixed?[fixed[1]]:fallback?[slot||common||fallback[1]]:[slot||common||placement];
 for(const v of sources){const url=webUrl(v);if(url)return {url};
   const m=webStr(v).match(/^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)\/view#tcg-file=([A-Za-z0-9_.-]+\.(?:png|jpe?g|webp))$/i);
   if(m&&approved.has(m[1])&&/^snkr-[A-Za-z0-9_.-]+\.(png|jpe?g|webp)$/i.test(m[2]))return {zip:m[1],member:m[2]};
 }
 return null;
}
function webCatalog(raw,genre,zipIds,hash){
 if(!WEB_GENRES.includes(genre))throw new Error('対象外');
 const c=webIndex(raw.cards[0],{genre:'ジャンル',kind:'区分',name:'カード名',model:'型番',adjusted:'調整価格（最優先）',standard:'標準価格',common:'共通画像URL',slot:'この枠画像URL',key:'商品キー',pid:'配置ID',page:'表番号',frame:'枠番号',rushId:'ラッシュのカードID',rushStatus:'ID照合状態',rushSpec:'ラッシュのカード名・仕様',qty:'Web買取枚数',qtyKey:'Web枚数商品キー（固定）'});
 const p=webIndex(raw.pages[0],{page:'買取表番号',kind:'区分',genre:'ジャンル',on:'掲載'});
 const t=webIndex(raw.placements[0],{key:'商品キー',pid:'配置ID',on:'画像を表示（入力）',image:'有効画像URL'});
 const enabled=new Map(raw.pages.slice(1).filter(r=>webBool(r[p.on])&&webStr(r[p.genre])===genre&&WEB_KINDS.includes(webStr(r[p.kind]))).map(r=>[String(Number(r[p.page])),webStr(r[p.kind])]));
 const placements=new Map(), repeated=new Set();
 for(const r of raw.placements.slice(1)){const pid=webStr(r[t.pid]);if(!pid)continue;if(placements.has(pid))repeated.add(pid);placements.set(pid,r);}
 const byKey=new Map(),qtyByKey=new Map();let held=0;
 // Collect quantities independently of page/placement, but only if the fixed key still equals the current product.
 for(const r of raw.cards.slice(1)){const key=webStr(r[c.key]);if(!key||key!==webStr(r[c.qtyKey]))continue;const qty=webNum(r[c.qty]);if(qty===null)continue;
   if(!qtyByKey.has(key))qtyByKey.set(key,new Set());qtyByKey.get(key).add(qty);}
 for(let i=1;i<raw.cards.length;i++){
   const r=raw.cards[i],key=webStr(r[c.key]),pid=webStr(r[c.pid]),kind=webStr(r[c.kind]);if(!key||!pid||!WEB_KINDS.includes(kind)||webStr(r[c.genre])!==genre||enabled.get(String(Number(r[c.page])))!==kind)continue;
   const placement=placements.get(pid);if(!placement||repeated.has(pid)||!webBool(placement[t.on])||webStr(placement[t.key])!==key){held++;continue;}
   const sourceName=webStr(r[c.name]),model=webStr(r[c.model]);if(!sourceName){held++;continue;}
   const oldFlag=/【(?:照合待ち|未照合|要確認)】$/.test(sourceName);
   const name=sourceName.replace(/【(?:照合待ち|未照合|要確認)】$/,'').trim();if(!name){held++;continue;}
   const expectedPrefix=genre==='ポケモン'?'pokemon:':'onepiece:';
   const linked=webStr(r[c.rushId]).startsWith(expectedPrefix)&&/^\d+$/.test(webStr(r[c.rushId]).slice(expectedPrefix.length))&&model&&webNorm(r[c.rushSpec]).includes(webNorm(model))&&/^(?:照合済み|前回取得価格（\d{4}-\d{2}-\d{2}）|当日価格確認済み)$/.test(webStr(r[c.rushStatus]));
   let val=webNum(r[c.adjusted]);if(val===null&&webStr(r[c.adjusted])==='')val=webNum(r[c.standard]);
   const price=val!==null&&val>0&&(!oldFlag||linked)?val:null;
   const img=webImage(raw.formulas[i]&&raw.formulas[i][0],r[c.slot],r[c.common],placement[t.image],zipIds);
   const identity=[genre,kind,webNorm(name),webNorm(model)].join('|');
   if(!byKey.has(key))byKey.set(key,{key,name,model,kind,identity,prices:new Set(),images:[],conflict:false});
   const group=byKey.get(key);if(group.identity!==identity){group.conflict=true;continue;}if(price!==null)group.prices.add(price);if(img)group.images.push(img);
 }
 const byIdentity=new Map();
 for(const g of byKey.values()){if(g.conflict){held++;continue;}if(!byIdentity.has(g.identity))byIdentity.set(g.identity,[]);byIdentity.get(g.identity).push(g);}
 const items=[],privateImages={};for(const groups of byIdentity.values()){
   // Exact name/model/type duplicate => one item, but disagreement becomes ASK/unknown quantity, not a guess.
   const g=groups[0], prices=new Set(groups.flatMap(x=>[...x.prices])), quantities=new Set(groups.flatMap(x=>[...(qtyByKey.get(x.key)||[])]));
   const id='web-'+hash(g.identity).slice(0,30), image=groups.flatMap(x=>x.images)[0]||null;
   const row={id,name:g.name,modelNumber:g.model,type:g.kind,price:prices.size===1?[...prices][0]:'ASK',remaining:quantities.size===1?[...quantities][0]:null,imageUrl:image&&image.url?image.url:''};
   if(image&&image.zip){row.imageKey='img-'+hash(image.zip+'|'+image.member).slice(0,30);privateImages[row.imageKey]=image;}
   items.push(row);
 }
 return {items,privateImages,held};
}
function webHash(s){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s,Utilities.Charset.UTF_8).map(x=>('0'+((x+256)%256).toString(16)).slice(-2)).join('');}
function webSettings(){
 const props=PropertiesService.getScriptProperties();
 const source=props.getProperty('TCG_WEB_SOURCE_ID'),legacy=props.getProperty('TCG_LEGACY_SOURCE_ID');
 if(!source||!legacy)throw new Error('未設定');
 const zipIds=new Set(JSON.parse(props.getProperty('TCG_WEB_ZIP_IDS')||'[]'));
 return {source,legacy,zipIds};
}
function webOpen(settings,genre){
 const sheet='設定_'+genre;
 const row=(Sheets.Spreadsheets.Values.get(settings.legacy,"'"+sheet+"'!A1:B1",{valueRenderOption:'UNFORMATTED_VALUE'}).values||[])[0]||[];
 return row[0]==='店頭営業中'&&row[1]===true;
}
function webRead(settings,genre){
 const rawValues=Sheets.Spreadsheets.Values.batchGet(settings.source,{ranges:["'買取表カード一覧'!A:AI","'買取表一覧'!A:E","'配置編集'!A:V"],valueRenderOption:'UNFORMATTED_VALUE'}).valueRanges.map(x=>x.values||[]);
 const formulas=Sheets.Spreadsheets.Values.get(settings.source,"'買取表カード一覧'!A:A",{valueRenderOption:'FORMULA'}).values||[];
 const [cards,pages,placements]=rawValues;
 if(!cards.length||!pages.length||!placements.length||cards.length>20000||placements.length>30000)throw new Error('参照範囲の確認');
 return webCatalog({cards,formulas,pages,placements},genre,settings.zipIds,webHash);
}
function webResponse(v){return ContentService.createTextOutput(JSON.stringify(v)).setMimeType(ContentService.MimeType.JSON);}
function doGet(e){
 try{
   const genre=webStr(e&&e.parameter&&e.parameter.category),action=webStr(e&&e.parameter&&e.parameter.action)||'catalog';
   if(!WEB_GENRES.includes(genre)||!['catalog','images'].includes(action))return webResponse({schema:WEB_SCHEMA,error:'対象外'});
   const settings=webSettings();if(!webOpen(settings,genre))return webResponse({schema:WEB_SCHEMA,isOpen:false,items:[]});
   const imageCache=CacheService.getScriptCache(),cacheKey='tcg-web-images-'+genre;
   if(action==='catalog'){const data=webRead(settings,genre);try{imageCache.put(cacheKey,JSON.stringify(data.privateImages),90);}catch(e){}return webResponse({schema:WEB_SCHEMA,isOpen:true,items:data.items});}
   let privateImages;try{privateImages=JSON.parse(imageCache.get(cacheKey)||'null');}catch(e){}
   if(!privateImages){privateImages=webRead(settings,genre).privateImages;try{imageCache.put(cacheKey,JSON.stringify(privateImages),90);}catch(e){}}
   const wanted=[...new Set(webStr(e.parameter.keys).split(',').filter(x=>/^img-[a-f0-9]{30}$/.test(x)))];if(wanted.length===0||wanted.length>12)return webResponse({schema:WEB_SCHEMA,error:'画像指定エラー'});
   const cache=new Map(),images={};let bytes=0;
   for(const key of wanted){const desc=privateImages[key];if(!desc||!settings.zipIds.has(desc.zip))continue;
     if(!cache.has(desc.zip)){const f=DriveApp.getFileById(desc.zip);if(f.getMimeType()!=='application/zip'||f.getSize()>20000000)continue;cache.set(desc.zip,Utilities.unzip(f.getBlob()));}
     const matches=cache.get(desc.zip).filter(b=>b.getName().split('/').pop()===desc.member);if(matches.length!==1)continue;
     const blob=matches[0],arr=blob.getBytes();if(arr.length>600000||bytes+arr.length>4500000)continue;const b=arr.map(x=>x&255);
     const mime=b[0]===255&&b[1]===216&&b[2]===255?'image/jpeg':b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71?'image/png':b[0]===82&&b[1]===73&&b[2]===70&&b[3]===70&&b[8]===87&&b[9]===69&&b[10]===66&&b[11]===80?'image/webp':'';
     if(!mime)continue;bytes+=arr.length;images[key]='data:'+mime+';base64,'+Utilities.base64Encode(arr);
   }
   return webResponse({schema:WEB_SCHEMA,isOpen:true,images});
 }catch(err){console.error('web buylist:',err&&err.message);return webResponse({schema:WEB_SCHEMA,error:'買取表を確認できません'});}
}