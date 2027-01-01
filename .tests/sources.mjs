// How long is the audio each source really gives for a song? Needs ffprobe; run it from the Mac.
//   node .tests/sources.mjs ['title singer' …]     `want`/`says` = the song's length, `jbsou`/`real` = the file's
import {execFile} from 'node:child_process';import {promisify} from 'node:util';const x=promisify(execFile);
const O='https://openmusic.lol/api';const q=(p)=>new URLSearchParams(p);
const j=async u=>{try{const r=await fetch(u,{signal:AbortSignal.timeout(30000)});const t=await r.text();try{return JSON.parse(t)}catch{return {err:r.status+' '+t.slice(0,60)}}}catch(e){return{err:e.message}}};
const dur=async u=>{if(!u)return null;try{return +(await x('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',u],{timeout:30000})).stdout}catch(e){return 'ERR '+String(e.stderr||e.message).slice(0,60)}};
const qs=process.argv.length>2?process.argv.slice(2):['ロストライン 茉ひる','Lemon 米津玄師','富士山下 陈奕迅'];
await Promise.all(qs.map(async k=>{
 const out=[k];const [n,qq,kw,kg]=await Promise.all([j(`${O}/netease/search?${q({id:k,limit:3})}`),j(`${O}/qq/search?${q({msg:k})}`),j(`${O}/kuwo/search?${q({name:k,page:1,limit:3})}`),j(`${O}/kugou/search?${q({keyword:k,page:1,pagesize:5})}`)]);
 const a=n[0];if(a){const r=await j(`${O}/jbsou/resolve?${q({type:'netease',id:a.id,title:a.name,artist:a.artist})}`);out.push(`  netease ${a.id} ${a.name}/${a.artist} want ${a.duration} jbsou ${await dur(r.url)} ${r.err??''}`)}
 for(const b of (qq.slice?.(0,2)??[])){const r=await j(`https://openlanguage.dawnstudio.app/api/song?id=qq:${b.song_mid}`);out.push(`  qq ${b.song_mid} ${b.song_title}/${b.singer_name} says ${r.seconds} real ${await dur(r.audio)} lrc ${r.lrc?.length}`)}
 const w=kw.data?.[0];if(w){const r=await j(`${O}/kuwo/detail?${q({id:w.rid,type:'song',level:'standard',format:'json'})}`);out.push(`  kuwo ${w.rid} ${w.name}/${w.artist} ${w.duration} real ${await dur(r.data?.url)}`)}else out.push('  kuwo none '+JSON.stringify(kw).slice(0,80));
 const g=kg.data?.lists?.[0];if(g){const r=await j(`${O}/kugou/url?${q({hash:g.FileHash,album_id:g.AlbumID??''})}`);out.push(`  kugou ${g.SongName}/${g.SingerName} ${g.Duration} real ${await dur(r.url)}`)}else out.push('  kugou none');
 console.log(out.join('\n'));
}));
