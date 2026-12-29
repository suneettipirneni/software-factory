import { light } from './parts'
export const skins = ['Factory', 'Kitchen', 'Studio', 'Office'] as const
export type Skin = (typeof skins)[number]
export const steel = 0x43495a,
  black = 0x10141a,
  trim = 0x242936,
  white = 0xdde2e6,
  yellow = 0xffae13,
  oak = 0xa16843
export const cyan = light(0x6ae3ff)
