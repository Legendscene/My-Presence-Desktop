import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks=vi.hoisted(()=>({ consent:vi.fn(), request:vi.fn(), get:vi.fn() }));
vi.mock('electron',()=>({
  BrowserWindow:{getFocusedWindow:()=>null},
  dialog:{showMessageBox:mocks.consent},
}));
vi.mock('node:https',()=>({default:{request:mocks.request,get:mocks.get}}));
import { resolveImageUrl, uploadBytes } from './imageUpload';

describe('public image publishing consent',()=>{
  const bytes=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]).toString('base64');
  beforeEach(()=>vi.resetAllMocks());
  it('does not send bytes when a user cancels',async()=>{
    mocks.consent.mockResolvedValue({response:0});
    await expect(uploadBytes(bytes,'image/png')).resolves.toEqual({ok:false,canceled:true});
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.consent).toHaveBeenCalledOnce();
    expect(mocks.consent.mock.calls[0][0]).toMatchObject({defaultId:0,cancelId:0});
  });
  it('sends to only the expressly selected host, without the original file name',async()=>{
    mocks.consent.mockResolvedValue({response:2});
    const sent=vi.fn();
    mocks.request.mockImplementation((_url,_options,onResponse)=>{
      const response=Object.assign(new EventEmitter(),{statusCode:200});
      onResponse(response);
      const end=()=>queueMicrotask(()=>{
        response.emit('data',Buffer.from(JSON.stringify({success:true,files:[{url:'https://uguu.se/test.png'}]})));
        response.emit('end');
      });
      const req=new EventEmitter();
      return Object.assign(req,{write:sent,end});
    });
    await expect(uploadBytes(bytes,'image/png')).resolves.toMatchObject({ok:true,url:'https://uguu.se/test.png'});
    expect(mocks.request).toHaveBeenCalledOnce();
    expect(mocks.request.mock.calls[0][0]).toBe('https://uguu.se/upload.php');
    expect(sent.mock.calls[0][0].toString('latin1')).toContain('filename="presence-image.png"');
  });
  it('resolves a supported source URL without consent or a public upload',async()=>{
    mocks.get.mockImplementation((_url,_options,onResponse)=>{
      const response=Object.assign(new EventEmitter(),{statusCode:200,headers:{}});
      onResponse(response);
      queueMicrotask(()=>{
        response.emit('data',Buffer.from('<meta property="og:image" content="https://media.tenor.com/public.gif">'));
        response.emit('end');
      });
      return new EventEmitter();
    });
    await expect(resolveImageUrl('https://tenor.com/view/example')).resolves.toEqual({ok:true,url:'https://media.tenor.com/public.gif',changed:true});
    expect(mocks.get).toHaveBeenCalledOnce();
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.consent).not.toHaveBeenCalled();
  });
  it('does not fetch a page on an unapproved host in the main process',async()=>{
    await expect(resolveImageUrl('https://unapproved.invalid/page')).resolves.toMatchObject({ok:false});
    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.request).not.toHaveBeenCalled();
  });
});
