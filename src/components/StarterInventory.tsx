import { type CSSProperties, type KeyboardEvent, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PixelItem, type PixelItemName } from './PixelItem';

const items: {
  icon: PixelItemName;
  name: string;
  label: string;
  description: string;
  href: string;
  action: string;
  color: string;
}[] = [
  {
    icon: 'sword',
    name: 'Diamond sword',
    label: 'For the challenge seekers',
    description: 'Tackle algorithms, data structures, or a tricky coding challenge.',
    href: '/projects?domain=cp-dsa',
    action: 'Explore CP & DSA projects',
    color: '#7ee3e2',
  },
  {
    icon: 'pickaxe',
    name: 'Builder’s pickaxe',
    label: 'For the makers',
    description: 'Dig into a web or game project and build something useful.',
    href: '/projects?domain=web-dev',
    action: 'Explore web & game projects',
    color: '#9ce49d',
  },
  {
    icon: 'book',
    name: 'Enchanted book',
    label: 'For the curious minds',
    description: 'Explore data, models, and a little open-source magic.',
    href: '/projects?domain=ai-ml',
    action: 'Explore AI projects',
    color: '#cfadff',
  },
  {
    icon: 'compass',
    name: 'Explorer’s compass',
    label: 'Find your starting point',
    description: 'Find a project that sparks your curiosity.',
    href: '/projects',
    action: 'Find your project',
    color: '#f5d684',
  },
  {
    icon: 'diamond',
    name: 'A little diamond',
    label: 'Small work. Real impact.',
    description: 'Meet the people making thoughtful contributions.',
    href: '/leaderboard',
    action: 'Meet the builders',
    color: '#8addeb',
  },
  {
    icon: 'apple',
    name: 'Camp apple',
    label: 'A little fuel for the journey',
    description: 'Get comfortable with Git, GitHub, and your first PR.',
    href: '/guide',
    action: 'Open Starter Quests',
    color: '#ffac97',
  },
  {
    icon: 'chest',
    name: 'Supply chest',
    label: 'Your idea belongs here',
    description: 'Propose your idea and find your people.',
    href: '/dashboard',
    action: 'Open your camp',
    color: '#efcb79',
  },
];

export function StarterInventory() {
  const [selected, setSelected] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const item = items[selected];
  const handleKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    let next = selected;
    if (event.key === 'ArrowRight') next = (selected + 1) % items.length;
    else if (event.key === 'ArrowLeft') next = (selected + items.length - 1) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (/^[1-7]$/.test(event.key)) next = Number(event.key) - 1;
    else return;
    event.preventDefault();
    setSelected(next);
    buttons.current[next]?.focus();
  };
  return (
    <div className='starter-inventory' style={{ '--item-color': item.color } as CSSProperties}>
      <div className='inventory-title'>
        <span>
          <PixelItem name='chest' size={20} /> Your starter inventory
        </span>
        <span>Pick a tool. Find your path.</span>
      </div>
      <div
        className='inventory-hotbar'
        role='toolbar'
        aria-label='Starter inventory'
        onKeyDown={handleKeys}
      >
        {items.map((entry, index) => (
          <button
            key={entry.icon}
            type='button'
            className={selected === index ? 'inventory-slot is-equipped' : 'inventory-slot'}
            aria-label={`Equip ${entry.name}`}
            aria-pressed={selected === index}
            tabIndex={selected === index ? 0 : -1}
            ref={(node) => {
              buttons.current[index] = node;
            }}
            onClick={() => setSelected(index)}
          >
            <span className='inventory-key' aria-hidden='true'>{index + 1}</span>
            <PixelItem name={entry.icon} size={34} />
            <span className='inventory-tooltip'>{entry.name}</span>
          </button>
        ))}
      </div>
      <div className='inventory-selection' aria-live='polite' aria-atomic='true'>
        <span className='equipped-item'>
          <PixelItem name={item.icon} size={49} />
        </span>
        <div>
          <span className='inventory-category'>{item.label}</span>
          <h3>{item.name}</h3>
          <p>{item.description}</p>
          <Link className='text-link' to={item.href}>{item.action}</Link>
        </div>
      </div>
    </div>
  );
}
