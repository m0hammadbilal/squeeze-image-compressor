import { build } from 'esbuild';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';

const config=JSON.parse(await readFile('wrangler.json','utf8'));
const [homeHtml,adminHtml]=await Promise.all(['index','admin'].map(name=>readFile('dist/'+name+'.html','utf8')));
await mkdir('dist/client',{recursive:true});
await mkdir('dist/templates',{recursive:true});
for(const file of await readdir('dist')) if(!['client','server','templates','.openai'].includes(file)) {
  const destination=['index.html','admin.html'].includes(file)?'templates':'client';
  await rename('dist/'+file,'dist/'+destination+'/'+file);
}
await build({entryPoints:['worker/index.ts'],bundle:true,platform:'browser',format:'esm',
  define:{__SQUEEZE_HOME_HTML__:JSON.stringify(homeHtml),__SQUEEZE_ADMIN_HTML__:JSON.stringify(adminHtml)},
  target:'es2022',outfile:'dist/server/index.js',minify:true,legalComments:'inline'});
await writeFile('dist/server/wrangler.json',JSON.stringify({...config,main:'index.js',
  assets:{...config.assets,directory:'../client'},d1_databases:config.d1_databases.map(db=>({...db,migrations_dir:'../../migrations'}))},null,2)+'\n');
const hosting=JSON.parse(await readFile('.openai/hosting.json','utf8'));
await mkdir('dist/.openai/drizzle/meta',{recursive:true});
const name='001-events';
const sql=await readFile('migrations/'+name+'.sql','utf8');
await writeFile('dist/.openai/hosting.json',JSON.stringify(hosting,null,2)+'\n');
await writeFile('dist/.openai/drizzle/'+name+'.sql',sql.replaceAll(';\n',';\n--> statement-breakpoint\n').replace(/--> statement-breakpoint\n$/,''));
await writeFile('dist/.openai/drizzle/meta/_journal.json',JSON.stringify({
  version:'7',dialect:'sqlite',entries:[{idx:0,version:'6',when:1795478400000,tag:name,breakpoints:true}]
},null,2)+'\n');
