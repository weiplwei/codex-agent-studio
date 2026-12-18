import React, { useEffect, useRef, useState } from 'react';
import { studioPets, type StudioPet, type StudioPetFloor } from './pet-sprites.js';
import { studioUrl } from './studio-url.js';
import './studio-pets.css';

interface StudioPetsProps {
  floor: StudioPetFloor;
  motion: boolean;
  night: boolean;
  onPet?: () => void;
}

function PetButton({ pet, onPet }: { pet: StudioPet; onPet?: () => void }) {
  const nextReaction = useRef(0);
  const [reaction, setReaction] = useState<number | null>(null);
  const line = reaction === null ? '' : pet.lines[reaction % pet.lines.length];

  useEffect(() => {
    if (reaction === null) return;
    const timer = window.setTimeout(() => setReaction(null), 2600);
    return () => window.clearTimeout(timer);
  }, [reaction]);

  return <div className="studio-pet" data-reacting={reaction !== null}
    style={{
      left: pet.x, top: pet.y, width: pet.size, height: pet.size,
      '--pet-travel': pet.patrol + 'px', '--pet-period': pet.period + 's',
      '--pet-delay': pet.delay + 's', '--pet-facing': pet.facesRight ? 1 : -1,
    } as React.CSSProperties}>
    <button type="button" className="studio-pet-button" data-pet={pet.id}
      aria-label={'摸摸' + pet.name} title={'摸摸' + pet.name}
      onClick={() => {
        setReaction(nextReaction.current++);
        onPet?.();
      }}>
      <span className="studio-pet-pose">
        <img draggable={false} alt="" src={studioUrl('/sprites/pets/' + pet.id + '.webp')}/>
      </span>
    </button>
    {line && <span key={reaction} className="studio-pet-hearts" aria-hidden="true">
      <span>♥</span><span>♥</span>
    </span>}
    <span className="studio-pet-line" role="status">{line && <span>{line}</span>}</span>
  </div>;
}

export function StudioPets({ floor, motion, night, onPet }: StudioPetsProps) {
  return <div className="studio-pets" data-motion={motion} data-night={night}>
    {studioPets[floor].map(pet => <PetButton key={pet.id} pet={pet} onPet={onPet}/>)}
  </div>;
}
