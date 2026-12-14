export const COLOR_THEMES = [
  { id: 'mint', name: '薄荷青', swatch: '#10B981' },
  { id: 'blue', name: '晴空蓝', swatch: '#3B82F6' },
  { id: 'violet', name: '星云紫', swatch: '#7C3AED' },
  { id: 'amber', name: '琥珀暖', swatch: '#D97706' },
  { id: 'rose', name: '绯樱粉', swatch: '#E11D48' },
  { id: 'ink', name: '极简墨黑', swatch: '#18181B' }
];

export function applyAppearance(colorMode = 'light', themeId = 'mint') {
  const safeMode = colorMode === 'dark' ? 'dark' : 'light';
  const safeTheme = COLOR_THEMES.some((t) => t.id === themeId) ? themeId : 'mint';
  document.documentElement.setAttribute('data-mode', safeMode);
  document.documentElement.setAttribute('data-theme', safeTheme);
  return { colorMode: safeMode, theme: safeTheme };
}
