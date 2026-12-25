import { type Chroma, type Grade, chromaKey, resolveGrade } from '@ave/shared';
import React, { useMemo } from 'react';

/** SVG filters used by the live preview. compose.py does the same arithmetic when exporting. */
const Box: React.FC<{ id: string; children: React.ReactNode }> = ({ id, children }) => <svg width="0" height="0" style={{ position: 'absolute' }}><filter id={id} colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">{children}</filter></svg>;
const row = (v: number[]) => v.map((x) => x.toFixed(5)).join(' ');

export const GradeFilter: React.FC<{ id: string; grade: Grade }> = ({ id, grade }) => {
  const g = useMemo(() => resolveGrade(grade), [grade]);
  if (g.identity) return null;
  const c = g.curves.map((v) => v.map((x) => x.toFixed(4)).join(' '));
  return <Box id={id}>
    <feColorMatrix type="matrix" values={`${g.matrix.map((r) => `${row(r)} 0 0`).join(' ')} 0 0 0 1 0`} />
    <feComponentTransfer><feFuncR type="table" tableValues={c[0]} /><feFuncG type="table" tableValues={c[1]} /><feFuncB type="table" tableValues={c[2]} /></feComponentTransfer>
  </Box>;
};
/** Green screen: take the key tint out of the colours, then make the screen transparent. */
export const ChromaFilter: React.FC<{ id: string; chroma: Chroma }> = ({ id, chroma }) => {
  const k = useMemo(() => chromaKey(chroma), [chroma]), w = 1 / (k.hi - k.lo);
  const tint = (sign: number) => `${k.spill.map((s) => `${row(k.p.map((p) => -Math.max(0, s * sign) * p))} 0 1`).join(' ')} 0 0 0 0 1`;
  return <Box id={id}>
    <feColorMatrix in="SourceGraphic" type="matrix" values={tint(1)} result="less" />
    <feColorMatrix in="SourceGraphic" type="matrix" values={tint(-1)} result="more" />
    <feComposite in="SourceGraphic" in2="less" operator="arithmetic" k1="0" k2="1" k3="1" k4="-1" result="one" />
    <feComposite in="one" in2="more" operator="arithmetic" k1="0" k2="1" k3="-1" k4="1" result="clean" />
    <feColorMatrix in="SourceGraphic" type="matrix" values={`0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${row(k.p.map((p) => -p * w))} 0 ${(k.hi * w).toFixed(5)}`} result="hole" />
    <feComposite in="clean" in2="hole" operator="in" />
  </Box>;
};
/** Blur across and down by different amounts, with red and blue pulled apart for glitches. */
export const SideFilter: React.FC<{ id: string; x: number; y: number; split: number }> = ({ id, x, y, split }) => <svg width="0" height="0" style={{ position: 'absolute' }}><filter id={id} colorInterpolationFilters="sRGB" x="-30%" y="-30%" width="160%" height="160%">
  {split >= 0.5 ? <>
    <feOffset in="SourceGraphic" dx={Math.round(split)} dy="0" result="r0" /><feColorMatrix in="r0" type="matrix" values="1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" result="r" />
    <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0" result="g" />
    <feOffset in="SourceGraphic" dx={-Math.round(split)} dy="0" result="b0" /><feColorMatrix in="b0" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0" result="b" />
    <feBlend in="r" in2="g" mode="screen" result="rg" /><feBlend in="rg" in2="b" mode="screen" result="all" />
  </> : <feOffset in="SourceGraphic" dx="0" dy="0" result="all" />}
  <feGaussianBlur in="all" stdDeviation={`${x.toFixed(2)} ${y.toFixed(2)}`} />
</filter></svg>;
