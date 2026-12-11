import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeBoxProps {
  url: string;
}

export function QrCodeBox({ url }: QrCodeBoxProps) {
  const [svgMarkup, setSvgMarkup] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toString(url, {
      type: 'svg',
      width: 144,
      margin: 1,
      color: {
        dark: '#0C0D10',
        light: '#F4F4F5',
      },
    })
      .then((svg) => {
        if (active) setSvgMarkup(svg);
      })
      .catch(() => {
        if (active) setSvgMarkup('');
      });
    return () => {
      active = false;
    };
  }, [url]);

  return (
    <div
      className="w-36 h-36 rounded-xl bg-[#F4F4F5] p-2 flex items-center justify-center shrink-0 overflow-hidden"
      aria-label={`QR code to join at ${url}`}
    >
      {svgMarkup ? (
        <div
          className="w-full h-full [&>svg]:w-full [&>svg]:h-full"
          dangerouslySetInnerHTML={{ __html: svgMarkup }}
        />
      ) : (
        <span className="text-xs font-mono text-[#0C0D10]">QR</span>
      )}
    </div>
  );
}
