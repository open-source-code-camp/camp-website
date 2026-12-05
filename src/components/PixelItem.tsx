export type PixelItemName =
  | 'sword'
  | 'pickaxe'
  | 'book'
  | 'diamond'
  | 'compass'
  | 'apple'
  | 'chest'
  | 'table'
  | 'potion'
  | 'grass'
  | 'torch';

/** Original, code-native inventory sprites. No texture downloads or icon fonts. */
export function PixelItem(
  { name, size = 32, className = '' }: { name: PixelItemName; size?: number; className?: string },
) {
  return (
    <svg
      className={`pixel-item ${className}`}
      width={size}
      height={size}
      viewBox='0 0 16 16'
      shapeRendering='crispEdges'
      aria-hidden='true'
      focusable='false'
    >
      {name === 'sword' && (
        <>
          <path d='M11 1h4v4h-2v2h-2v2H9v2H7V9H5V7h2V5h2V3h2Z' fill='#173f49' />
          <path d='M12 2h2v2h-2v2h-2v2H8v2H6V8h2V6h2V4h2Z' fill='#52d9db' />
          <path d='M12 2h2v1h-2v2h-2v2H8v2H7V8h2V6h2V4h1Z' fill='#b4fff0' />
          <path d='M5 9h2v2H5v2H3v2H1v-2h2v-2h2Z' fill='#51372b' />
          <path d='M5 10h1v1H5v2H3v1H2v-1h1v-2h2Z' fill='#c39651' />
          <path d='M3 7h2v2h2v2h2v2H7v-2H5V9H3Z' fill='#f4c66b' />
          <path d='M3 7h2v1H3Zm4 4h2v1H7Z' fill='#ffe5a1' />
        </>
      )}
      {name === 'pickaxe' && (
        <>
          <path d='M5 1h6v1h2v2h1v4h-2V5h-2V4H7v1H4V3h1Z' fill='#214b4b' />
          <path d='M5 2h6v1h2v3h-1V4h-2V3H5Z' fill='#81ece0' />
          <path d='M7 4h3v2H8v2H6v2H4v2H2v2H1v-3h2V9h2V7h2Z' fill='#5c402d' />
          <path d='M8 5h1v1H8v2H6v2H4v2H2v1H1v-1h2v-2h2V8h2V6h1Z' fill='#d4a15d' />
          <path d='M5 2h6v1H5Z' fill='#bdffe8' />
        </>
      )}
      {name === 'book' && (
        <>
          <path d='M3 1h9v1h1v12H3v-1H2V2h1Z' fill='#422b5d' />
          <path d='M4 2h8v10H4Z' fill='#a878e8' />
          <path d='M4 2h1v10H4Z' fill='#d0a2ff' />
          <path d='M5 4h5v1H5Zm1 2h3v3H6Z' fill='#f8d77f' />
          <path d='M7 5h1v5H7Z' fill='#fff0bc' />
          <path d='M3 12h9v2H3Z' fill='#fff0cf' />
          <path d='M4 13h8v1H4Z' fill='#c8ad8a' />
          <path d='M10 12h1v3h-1Z' fill='#f48385' />
        </>
      )}
      {name === 'diamond' && (
        <>
          <path d='M5 2h6v1h2v2h1v4h-2v2h-2v2H6v-2H4V9H2V5h1V3h2Z' fill='#245564' />
          <path d='M5 3h6v1h2v4h-2v2H9v2H7v-2H5V8H3V5h2Z' fill='#69e2e1' />
          <path d='M5 3h3v2H5v3H3V5h2Z' fill='#c6fff1' />
          <path d='M8 5h4v3h-2v2H8Z' fill='#35b5c9' />
          <path d='M7 5h2v3H7Z' fill='#a1fff0' />
        </>
      )}
      {name === 'compass' && (
        <>
          <path d='M5 1h6v1h2v2h1v8h-2v2H4v-2H2V4h1V2h2Z' fill='#273e48' />
          <path d='M5 2h6v1h2v8h-2v2H5v-1H3V4h2Z' fill='#c8d2c1' />
          <path d='M5 4h6v1h1v5h-2v2H6v-1H4V6h1Z' fill='#3e5e57' />
          <path d='M9 3h2v3H9v2H7V6h2Z' fill='#ff8c7f' />
          <path d='M7 8h2v2H7v2H5v-2h2Z' fill='#c8f1db' />
          <path d='M7 7h2v2H7Z' fill='#ffe19a' />
        </>
      )}
      {name === 'apple' && (
        <>
          <path d='M7 1h2v3H7Z' fill='#8c613e' />
          <path d='M9 1h4v2H9Z' fill='#84d985' />
          <path d='M3 4h4v1h2V4h4v1h1v6h-1v2h-2v1H5v-1H3v-2H2V5h1Z' fill='#963e46' />
          <path d='M3 5h4v1h2V5h4v6h-2v2H5v-1H3Z' fill='#f47772' />
          <path d='M4 6h2v2H4Z' fill='#ffc09c' />
          <path d='M10 10h3v1h-2v2H8v-1h2Z' fill='#d65263' />
        </>
      )}
      {name === 'chest' && (
        <>
          <path d='M2 3h12v1h1v10H1V4h1Z' fill='#553b2a' />
          <path d='M2 4h12v9H2Z' fill='#b77c3b' />
          <path d='M3 4h10v3H3Z' fill='#e4af54' />
          <path d='M2 7h12v2H2Z' fill='#5c462d' />
          <path d='M3 9h3v3H3Zm7 0h3v3h-3Z' fill='#cd9347' />
          <path d='M7 6h2v4H7Z' fill='#f8d782' />
          <path d='M7 7h1v2H7Z' fill='#fff0bd' />
        </>
      )}
      {name === 'table' && (
        <>
          <path d='M1 2h14v12H1Z' fill='#56382b' />
          <path d='M2 3h12v4H2Z' fill='#e2aa72' />
          <path
            d='M3 3h2v1H3Zm4 0h2v1H7Zm4 0h2v1h-2ZM3 5h2v1H3Zm4 0h2v1H7Zm4 0h2v1h-2Z'
            fill='#83513a'
          />
          <path d='M2 8h12v5H2Z' fill='#b67d50' />
          <path d='M4 9h2v4H4Zm6 0h2v4h-2Z' fill='#724632' />
          <path d='M2 8h1v5H2Zm11 0h1v5h-1Z' fill='#e2ac73' />
        </>
      )}
      {name === 'potion' && (
        <>
          <path d='M6 1h4v2H6Z' fill='#ad8451' />
          <path d='M5 3h6v4h2v2h1v4h-2v1H4v-1H2V9h1V7h2Z' fill='#5e4d85' />
          <path d='M6 3h4v5h2v1h1v3h-2v1H5v-1H3V9h1V8h2Z' fill='#c8e9ec' />
          <path d='M4 9h8v3h-2v1H6v-1H4Z' fill='#b68aff' />
          <path d='M4 9h2v2H4Zm3 2h2v1H7Z' fill='#e6caff' />
          <path d='M7 4h1v3H7Z' fill='#f0ffff' />
        </>
      )}
      {name === 'grass' && (
        <>
          <path d='M1 3h14v11H1Z' fill='#5d4030' />
          <path d='M1 3h14v4h-2V6h-2v2H9V6H6v1H3V6H1Z' fill='#81c765' />
          <path d='M2 3h3v1H2Zm5 0h3v1H7Zm5 0h2v1h-2Z' fill='#b4e587' />
          <path d='M3 8h2v2H3Zm5 1h2v2H8Zm4-1h2v2h-2ZM5 12h2v1H5Z' fill='#a6734a' />
        </>
      )}
      {name === 'torch' && (
        <>
          <path d='M7 1h2v2h2v5H5V4h2Z' fill='#ffb64e' />
          <path d='M7 3h2v4H7Z' fill='#fff1aa' />
          <path d='M6 8h4v6H6Z' fill='#7c512f' />
          <path d='M7 8h2v6H7Z' fill='#d2a05a' />
        </>
      )}
    </svg>
  );
}
