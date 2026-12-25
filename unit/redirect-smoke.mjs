import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
const s=createServer((req,res)=>{
  if(req.url==='/'){res.writeHead(302,{location:'/web/index.php/auth/login'});res.end();}
  else res.end('Mock sign in');
});
s.listen(0,'127.0.0.1',()=>{
  const child=spawn(process.execPath,['node_modules/@playwright/test/cli.js','test','-g','@TC-AUTH-001'],{stdio:'inherit',env:{...process.env,ALLOW_TEST_WRITES:'yes',ORANGEHRM_URL:'http://127.0.0.1:'+s.address().port,ORANGEHRM_USERNAME:'fixture',ORANGEHRM_PASSWORD:'mock-only-value'}});
  child.on('exit',code=>{s.close();process.exitCode=code});
});
