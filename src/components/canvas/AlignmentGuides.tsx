import React from 'react';

interface AlignmentGuidesProps {
  vertical: number[];
  horizontal: number[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const AlignmentGuides: React.FC<AlignmentGuidesProps> = ({
  vertical,
  horizontal,
  minX,
  minY,
  maxX,
  maxY,
}) => {
  return (
    <g className="alignment-guides" pointerEvents="none">
      {vertical.map((x, index) => (
        <line
          key={`v-${index}`}
          x1={x}
          y1={minY - 50}
          x2={x}
          y2={maxY + 50}
          stroke="#ef4444"
          strokeWidth="1"
          strokeDasharray="4,4"
          opacity="0.8"
        />
      ))}
      {horizontal.map((y, index) => (
        <line
          key={`h-${index}`}
          x1={minX - 50}
          y1={y}
          x2={maxX + 50}
          y2={y}
          stroke="#ef4444"
          strokeWidth="1"
          strokeDasharray="4,4"
          opacity="0.8"
        />
      ))}
    </g>
  );
};
