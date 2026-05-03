require('dotenv').config({path:'../.env'});
const express=require('express'),cors=require('cors'),crypto=require('crypto'),fetch=require('node-fetch'),path=require('path');
const app=express(),PORT=process.env.PORT||3000;
app.use(cors());app.use(express.json());app.use(express.static(path.join(__dirname,'..')));
function bvRequest(method,endpoint,body=''){const timestamp=Date.now(),signature=crypto.createHmac('sha256',process.env.BITVAVO_API_SECRET||'').update(timestamp+method+'/v2'+endpoint+body).digest('hex');return fetch((process.env.BITVAVO_API_URL||'https://api.bitvavo.com/v2')+endpoint,{method,headers:{'Bitvavo-Access-Key':process.env.BITVAVO_API_KEY||'','Bitvavo-Access-Signature':signature,'Bitvavo-Access-Timestamp':timestamp,'Content-Type':'application/json'},body:body||undefined}).then(r=>r.json())}
app.get('/api/health',(req,res)=>{res.json({success:true,status:'online',version:'1.0.0',brammoFee:'1%'})});
app.get('/api/markets',async(req,res)=>{try{const markets=await bvRequest('GET','/markets'),prices=await bvRequest('GET','/ticker/price'),combined=markets.filter(m=>m.status==='trading').map(market=>{const pd=prices.find(p=>p.market===market.market)||{};return{...market,lastPrice:pd.price||null}});res.json({success:true,data:combined,count:combined.length})}catch(err){res.status(500).json({success:false,error:err.message})}});
app.get('/api/ticker/all',async(req,res)=>{try{const tickers=await bvRequest('GET','/ticker/price');res.json({success:true,data:tickers})}catch(err){res.status(500).json({success:false,error:err.message})}});
app.get('/api/balance',async(req,res)=>{try{const balance=await bvRequest('GET','/balance');res.json({success:true,data:balance})}catch(err){res.status(500).json({success:false,error:err.message})}});
app.get('*',(req,res)=>{res.sendFile(path.join(__dirname,'..','index.html'))});
app.listen(PORT,()=>{console.log('🚀 Brammo Exchange draait op poort '+PORT)});