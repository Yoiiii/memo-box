import React from 'react';
import appIcon from '../assets/memobox-icon.png';

/**
 * 拾光盒 · MemoBox 官方应用图标（D 版 3D 缎面薄荷青拾光盒）
 */
export default function BrandLogo({ className = 'w-6 h-6' }) {
  return (
    <img
      src={appIcon}
      alt="拾光盒"
      draggable={false}
      className={`${className} object-contain select-none`}
    />
  );
}
