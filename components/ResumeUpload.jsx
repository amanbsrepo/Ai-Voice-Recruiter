'use client';

import { useRef, useState } from 'react';
import { CloudUpload, FileText, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { resumeFileLimitMB, resumeFileTypes, uploadResumeText } from '@/services/resumeUpload';

export default function ResumeUpload({ fileName, onResume, onRemove, onReading }) {
  const input = useRef(null);
  const [reading, setReading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState('');

  async function upload(file) {
    if (!file || reading) return;
    setReading(true);
    onReading?.(true);
    setError('');
    try {
      onResume(await uploadResumeText(file), file.name);
    } catch (failure) {
      setError(failure.response?.data?.error ?? (failure.response ? 'Could not read the resume.' : failure.message));
    } finally {
      setReading(false);
      onReading?.(false);
    }
  }

  const drop = {
    onDragOver: (event) => { event.preventDefault(); setDragOver(true); },
    onDragLeave: () => setDragOver(false),
    onDrop: (event) => {
      event.preventDefault();
      setDragOver(false);
      upload(event.dataTransfer.files?.[0]);
    },
  };

  return (
    <div className='mt-2'>
      <input ref={input} type='file' accept={resumeFileTypes} className='hidden' aria-label='Resume file'
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          upload(file);
        }} />
      {fileName ? (
        <div {...drop} className={`flex flex-wrap items-center gap-3 rounded-md border p-3 ${dragOver ? 'border-primary bg-blue-50' : ''}`}>
          {reading ? <Loader2 className='size-5 shrink-0 animate-spin text-primary' /> : <FileText className='size-5 shrink-0 text-primary' />}
          <span className='min-w-0 flex-1 basis-40 truncate text-sm font-medium' title={fileName}>{reading ? 'Reading resume…' : fileName}</span>
          <span className='flex gap-2'>
            <Button type='button' size='sm' variant='outline' disabled={reading} onClick={() => input.current?.click()}>Change resume</Button>
            <Button type='button' size='sm' variant='ghost' disabled={reading} onClick={() => { setError(''); onRemove(); }}>Remove</Button>
          </span>
        </div>
      ) : (
        <button type='button' disabled={reading} {...drop} onClick={() => input.current?.click()}
          className={`flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center ${dragOver ? 'border-primary bg-blue-50' : 'border-gray-300 hover:bg-secondary'}`}>
          {reading ? <Loader2 className='size-8 animate-spin text-primary' /> : <CloudUpload className='size-8 text-primary' />}
          <span className='font-medium'>{reading ? 'Reading resume…' : 'Click to upload or drop the resume here'}</span>
          <span className='text-sm text-gray-500'>PDF, DOCX, TXT or MD, up to {resumeFileLimitMB} MB</span>
        </button>
      )}
      {error && <p role='alert' className='mt-2 text-sm text-red-700'>{error}</p>}
    </div>
  );
}
