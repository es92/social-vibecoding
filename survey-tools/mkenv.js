process.chdir('/home/user/social-vibecoding');
const crypto=require('crypto'),fs=require('fs');
const { bech32m } = require('/home/user/social-vibecoding/node_modules/bech32');
const secret=()=>crypto.randomBytes(32).toString('hex');
const keys=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
const pem=(k,type)=>k.export({format:'pem',type}).replace(/\n/g,'\\n');
const d=secret();
const env={ADMIN_USERNAME:'localadmin',ADMIN_PASSWORD:secret(),SESSION_SECRET:secret(),USERNODE_DOMAIN:'localhost',CLI_CANONICAL_ORIGIN:'http://localhost:3000',USERNODE_DB_PASSWORD:'localdev',DATA_ENCRYPTION_KEY:d,JWT_SECRET:d,IFRAME_JWT_PRIVATE_KEY:pem(keys.privateKey,'pkcs8'),IFRAME_JWT_PUBLIC_KEY:pem(keys.publicKey,'spki'),WORKER_JWT_SECRET:secret(),EDGE_JWT_SECRET:secret(),NODE_RPC_URL:'http://127.0.0.1:9',EXPLORER_UPSTREAM:'127.0.0.1:9',TOPOCHAIN_PARTNER_API_KEY:secret(),NATIVE_SESSION_V2_TESTNET_CHAIN_ID:bech32m.encode('utc',bech32m.toWords(crypto.randomBytes(32)),1023),USERNODE_LOCAL_DEV:'1',SHOTS_ENABLED:'true',APP_HEAL_INTERVAL_MS:'0',NODE_ENV:'development',USERNODE_ENV:'staging',DATABASE_URL:'postgres://usernode:localdev@127.0.0.1:5432/usernode',MAX_APPS:'0',PORT:'3000',DOCKER_NETWORK:'usernode-net',PLATFORM_INTERNAL_URL:'http://127.0.0.1:3000'};
fs.writeFileSync(process.argv[2],JSON.stringify(env,null,1),{mode:0o600});
