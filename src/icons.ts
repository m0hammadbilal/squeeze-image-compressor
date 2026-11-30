const paths={
  plus:'<path d="M12 5v14M5 12h14"/>',
  files:'<rect x="7" y="7" width="13" height="13" rx="2"/><path d="M16 4H6a2 2 0 0 0-2 2v10"/>',
  settings:'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="#221f27"/><circle cx="15" cy="17" r="2" fill="#221f27"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  chevron:'<path d="m8 10 4 4 4-4"/>',
  x:'<path d="m6 6 12 12M18 6 6 18"/>',
  compare:'<path d="M12 3v18M8 8l-4 4 4 4m8-8 4 4-4 4"/>'
};
export const icon=(name:keyof typeof paths)=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
