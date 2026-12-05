import { useId } from 'react';
import type { DomainId } from '../types';

type Point = [number, number];
export function World(
  { biome = 'web-dev', compact = false }: { biome?: DomainId; compact?: boolean },
) {
  const gradientId = `sky-${useId().replaceAll(':', '')}`;
  const palette = biome === 'ai-ml'
    ? {
      top: '#6871a4',
      left: '#424b73',
      right: '#303858',
      leaf: '#a594d9',
      leafLeft: '#8174ab',
      leafRight: '#635789',
      trunk: '#5f5386',
      glow: '#c0a0f8',
    }
    : biome === 'game-dev'
    ? {
      top: '#8d9f68',
      left: '#657849',
      right: '#47583d',
      leaf: '#c1c47e',
      leafLeft: '#9ca764',
      leafRight: '#7b8d54',
      trunk: '#73644a',
      glow: '#e9cc77',
    }
    : {
      top: '#7d9968',
      left: '#655d49',
      right: '#484c3c',
      leaf: '#a5b67b',
      leafLeft: '#7b9864',
      leafRight: '#59774e',
      trunk: '#806656',
      glow: '#e6b3a3',
    };
  const roof = biome === 'game-dev'
    ? { top: '#c3aa72', left: '#96804e', right: '#705e3e' }
    : biome === 'ai-ml'
    ? { top: '#aea1d0', left: '#80749f', right: '#5e557b' }
    : { top: '#c18b74', left: '#946550', right: '#734c41' };
  const project = (
    x: number,
    y: number,
    z: number,
  ): Point => [395 + (x - y) * 25, 155 + (x + y) * 12.5 - z * 25];
  const points = (values: Point[]) => values.map((point) => point.join(',')).join(' ');
  const cube = (
    x: number,
    y: number,
    z: number,
    top: string,
    left: string,
    right: string,
    key: string,
    height = 1,
  ) => {
    const a = project(x, y, z),
      b = project(x + 1, y, z),
      c = project(x + 1, y + 1, z),
      d = project(x, y + 1, z),
      ab = project(x, y, z - height),
      cb = project(x + 1, y + 1, z - height),
      db = project(x, y + 1, z - height);
    return (
      <g key={key}>
        <polygon points={points([d, c, cb, db])} fill={right} />
        <polygon points={points([a, d, db, ab])} fill={left} />
        <polygon points={points([a, b, c, d])} fill={top} />
      </g>
    );
  };
  const objects: { depth: number; node: React.ReactNode }[] = [];
  const size = compact ? 9 : 13;
  for (let sum = 0; sum <= size * 2; sum++) {
    for (let x = 0; x < size; x++) {
      const y = sum - x;
      if (y < 0 || y >= size) continue;
      const corner = (x < 2 && y < 2) || (x > size - 3 && y > size - 3) ||
        (x === 0 && y === size - 1);
      if (corner) continue;
      const z = (x * 7 + y * 11) % 13 === 0 ? 1.25 : 1;
      const path = !compact && (x === 6 || (y === 8 && x > 4));
      const top = path ? '#b6a18c' : (x + y) % 5 === 0 ? palette.leaf : palette.top;
      objects.push({
        depth: x + y,
        node: cube(
          x,
          y,
          z,
          top,
          palette.left,
          palette.right,
          `ground-${x}-${y}`,
          (x === size - 1 || y === size - 1) ? 2.6 : 1.8,
        ),
      });
    }
  }
  const tree = (x: number, y: number, height: number) => {
    const node = (
      <g key={`tree-${x}-${y}`}>
        {cube(x, y, height - 0.3, palette.trunk, '#76604d', '#57493e', 'trunk', height - 1)}
        {cube(
          x - .6,
          y - .6,
          height + .4,
          palette.leaf,
          palette.leafLeft,
          palette.leafRight,
          'leaves-low',
          1.1,
        )}
        {cube(
          x - .25,
          y - .25,
          height + 1.25,
          palette.leaf,
          palette.leafLeft,
          palette.leafRight,
          'leaves-top',
          .9,
        )}
      </g>
    );
    objects.push({ depth: x + y + .6, node });
  };
  (compact
    ? [[1, 4, 3], [5, 1, 3.4], [7, 5, 2.8]]
    : [[1, 4, 3.5], [2, 2, 3], [3, 0, 3.2], [0, 7, 2.8], [9, 2, 3.5], [11, 5, 3], [10, 10, 3], [
      3,
      10,
      3.5,
    ], [1, 9, 2.7]]).forEach(([x, y, h]) => tree(x, y, h));
  const bx = compact ? 3 : 4, by = compact ? 3 : 5;
  const building = (
    <g key='building'>
      {[0, 1, 2].flatMap((dx) =>
        [0, 1].map((dy) =>
          cube(bx + dx, by + dy, 3.4, '#b8b5a2', '#928674', '#6f685b', `wall-${dx}-${dy}`, 2.4)
        )
      )}
      {[0, 1, 2, 3].flatMap((dx) =>
        [0, 1, 2].map((dy) =>
          cube(
            bx - .5 + dx,
            by - .5 + dy,
            3.8,
            roof.top,
            roof.left,
            roof.right,
            `roof-${dx}-${dy}`,
            .45,
          )
        )
      )}
      {cube(bx + 1, by + 2.04, 2.5, '#e8c48a', '#e8c48a', '#c3a170', 'door', 1.35)}
      {cube(bx + 2, by + 2.04, 2.8, '#c1d8cc', '#c1d8cc', '#8eaca0', 'window', .7)}
      {cube(bx, by + 2.04, 2.8, '#c1d8cc', '#c1d8cc', '#8eaca0', 'window-2', .7)}
      {cube(bx, by, 4.4, '#c1bba3', '#9b9985', '#81726b', 'chimney', .8)}
    </g>
  );
  objects.push({ depth: bx + by + 3.1, node: building });
  if (!compact) {
    objects.push({
      depth: 15.5,
      node: (
        <g key='portal'>
          {[0, 1, 2].map((i) => cube(9, 5, 2 + i, '#a49ac3', '#6a6083', '#4d476d', `p-l-${i}`))}
          {[0, 1, 2].map((i) => cube(11, 5, 2 + i, '#a49ac3', '#6a6083', '#4d476d', `p-r-${i}`))}
          {[0, 1, 2].map((i) =>
            cube(9 + i, 5, 4.5, '#b5a4dc', '#7e6c9f', '#66558b', `p-top-${i}`, .5)
          )}
          {cube(10, 5, 3.9, '#b5a4dc', '#ac91d5', '#8773b8', 'portal-glow', 2.7)}
        </g>
      ),
    });
    objects.push({
      depth: 17,
      node: (
        <g key='campfire'>
          {cube(7.5, 8, 1.5, '#9a8260', '#776247', '#60543e', 'log', .3)}
          {cube(7.5, 8, 2.4, '#f7db8a', '#edb66b', '#dc965b', 'fire', .9)}
          {cube(7.6, 8.1, 2.9, '#fff0b1', '#f7d981', '#eeb65e', 'flame', .5)}
        </g>
      ),
    });
  }
  objects.sort((a, b) => a.depth - b.depth);
  return (
    <svg
      className={`voxel-world ${compact ? 'compact' : ''}`}
      viewBox={compact ? '125 65 540 430' : '0 0 800 620'}
      role='img'
      aria-label={`${
        biome === 'ai-ml'
          ? 'Circuit Caverns'
          : biome === 'game-dev'
          ? 'Arcade Valley'
          : 'Builder’s Village'
      }: an original block-built landscape with trees and a community workshop`}
    >
      <defs>
        <radialGradient id={gradientId}>
          <stop stopColor={biome === 'ai-ml' ? '#4c4265' : '#47654c'} stopOpacity='.55' />
          <stop offset='1' stopColor='#1e3027' stopOpacity='0' />
        </radialGradient>
      </defs>
      <ellipse cx='400' cy='300' rx='370' ry='295' fill={`url(#${gradientId})`} />
      {!compact && (
        <g opacity='.7'>
          <path
            d='M60 200v-35h25v-35h38v-34h35v34h25v36h40v34ZM575 200v-45h30v-45h40v-37h30v37h28v45h34v45Z'
            fill='#2f4839'
          />
          <path d='M215 150v-35h30V82h32v33h31v35ZM475 124V91h28V63h35v28h25v33Z' fill='#48614a' />
          <rect x='608' y='57' width='44' height='44' fill='#dec28c' />
          <path
            className='pixel-cloud cloud-one'
            d='M121 76h30V61h49v15h27v17H121Z'
            fill='#c5cfb9'
          />
          <path
            className='pixel-cloud cloud-two'
            d='M428 46h24V34h45v12h33v17H428Z'
            fill='#9eaf9a'
          />
        </g>
      )}
      <ellipse
        cx='400'
        cy={compact ? 370 : 465}
        rx={compact ? 205 : 280}
        ry='45'
        fill='#0d1711'
        opacity='.3'
      />
      <g>{objects.map((item) => item.node)}</g>
      {!compact && (
        <g fill='#d6d8ae' opacity='.8'>
          <rect x='166' y='328' width='4' height='4' />
          <rect x='639' y='296' width='4' height='4' />
          <rect x='580' y='418' width='3' height='3' />
          <rect x='277' y='459' width='3' height='3' />
        </g>
      )}
    </svg>
  );
}
