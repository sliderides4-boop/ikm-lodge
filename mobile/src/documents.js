import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import {Capacitor} from '@capacitor/core';
import {Filesystem,Directory} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';
import {money,ref} from './domain.js';
const safe=value=>String(value??'').normalize('NFKD').replace(/[^\x20-\x7E]/g,'?');
export async function documentBytes(invoice,receipt,demo){
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
 const green=rgb(.07,.11,.21),muted=rgb(.31,.36,.46);let page=doc.addPage([595,842]),y=790;
 const text=(s,size=11,f=font,color=green)=>{if(y<45){page=doc.addPage([595,842]);y=790}page.drawText(safe(s).slice(0,96),{x:42,y,size,font:f,color});y-=size+11};
 text('HOSPITALITY MANAGEMENT',20,bold);text(receipt?'PAYMENT ACKNOWLEDGEMENT':'COMMERCIAL INVOICE',14,bold);
 text('NOT FISCALISED - NOT A FISCAL TAX INVOICE',12,bold);
 text(demo?'FICTIONAL DEMONSTRATION ONLY':(receipt?.pending||invoice.pending?'PROVISIONAL / PENDING SERVER RECONCILIATION':'RECORDED / NOT FISCALISED'),10,bold,muted);
 text('Invoice: '+ref('INV',invoice.id),9);text('Customer: '+invoice.customer);
 text('Issued: '+invoice.created_at+' | Currency USD',9);
 if(receipt){text('Receipt: '+ref('REC',receipt.id),9);text('Payment: '+money(receipt.amount_cents)+' / '+receipt.method,15,bold);text('Cashier: '+receipt.cashier);text('Captured: '+(receipt.captured_at||receipt.created_at),9);text('Recorded: '+receipt.created_at,9);if(receipt.payment_ref)text('Reference: '+receipt.payment_ref)}
 else{for(const line of invoice.lines){text(line.description,12,bold);text(line.qty+' x '+money(line.unit_cents)+' = '+money(line.total_cents),11, font,muted)}text('Total: '+money(invoice.total_cents),17,bold)}
 text('Recorded payments: '+money(invoice.paid_cents));text('Outstanding: '+money(invoice.total_cents-invoice.paid_cents),15,bold);
 text('VAT has not been certified or fiscalised by this document.',10, font,muted);
 return await doc.save();
}
export async function shareDocument(invoice,receipt,demo){
 const bytes=await documentBytes(invoice,receipt,demo),name=ref(receipt?'REC':'INV',receipt?.id||invoice.id)+'.pdf';
 if(Capacitor.isNativePlatform()){
  const data=btoa(Array.from(bytes,v=>String.fromCharCode(v)).join(''));
  const saved=await Filesystem.writeFile({path:name,data,directory:Directory.Cache});
  await Share.share({title:receipt?'Payment acknowledgement':'Commercial invoice',files:[saved.uri],dialogTitle:'Share or print document'});
 }else{const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
}
