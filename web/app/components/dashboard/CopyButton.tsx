'use client';

import { useState } from 'react';
import Icon from '@/app/components/dashboard/Icon';

export default function CopyButton({ value, label = 'Copy', className = '' }: { value: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11.5px] font-medium transition-colors ${
        copied ? 'border-[#7c5ce8]/45 bg-[#7c5ce8]/12 text-[#6a49d8]' : 'border-[#e1dbf0] bg-[#f7f5fc] text-[#3a3453] hover:border-[#d3cbea] hover:text-[#1b1535]'
      } ${className}`}
    >
      <Icon name={copied ? 'check' : 'copy'} className="h-3 w-3" />
      {copied ? 'Copied' : label}
    </button>
  );
}
