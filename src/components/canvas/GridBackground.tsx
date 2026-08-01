import React from 'react';

interface GridBackgroundProps {
  showGrid: boolean;
  zoom: number;
}

export const GridBackground: React.FC<GridBackgroundProps> = ({ showGrid, zoom }) => {
  if (!showGrid) return null;

  const gridSize = 20;
  const majorGridSize = 100;

  return (
    <defs>
      <pattern
        id="smallGrid"
        width={gridSize * zoom}
        height={gridSize * zoom}
        patternUnits="userSpaceOnUse"
      >
        <path
          d={`M ${gridSize * zoom} 0 L 0 0 0 ${gridSize * zoom}`}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth="0.5"
          opacity="0.5"
        />
      </pattern>
      <pattern
        id="grid"
        width={majorGridSize * zoom}
        height={majorGridSize * zoom}
        patternUnits="userSpaceOnUse"
      >
        <rect width={majorGridSize * zoom} height={majorGridSize * zoom} fill="url(#smallGrid)" />
        <path
          d={`M ${majorGridSize * zoom} 0 L 0 0 0 ${majorGridSize * zoom}`}
          fill="none"
          stroke="#cbd5e1"
          strokeWidth="1"
        />
      </pattern>
    </defs>
  );
};
