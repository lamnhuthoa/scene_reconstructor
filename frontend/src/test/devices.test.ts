import { expect, test } from 'vitest'
import { allDeviceChoices, computedOn, deviceChoices, shortName } from '../lib/devices'
import { DeviceOption, HealthResponse, JobMetrics } from '../types'

test.each([
  ['NVIDIA GeForce RTX 4090', 'RTX 4090'],
  ['NVIDIA RTX A3000 Laptop GPU', 'RTX A3000'],
  ['Intel(R) Iris(R) Xe Graphics', 'Iris Xe'],
  ['AMD Radeon RX 7800 XT', 'Radeon RX 7800 XT'],
  ['AMD Ryzen 9 7950X 16-Core Processor', 'Ryzen 9 7950X'],
  ['Apple M2 Pro', 'Apple M2 Pro'],
  ['Intel graphics card', 'card'],
  ['NVIDIA', 'NVIDIA'],
])('%s is called %s', (name, short) => {
  expect(shortName(name)).toBe(short)
})

const card = (number: number, name: string): DeviceOption => ({ id: `cuda:${number}`, kind: 'gpu', name })
const CPU: DeviceOption = { id: 'cpu', kind: 'cpu', name: 'Some CPU' }
const health = (devices: DeviceOption[], usable: string[]): HealthResponse => ({
  status: 'healthy',
  inference_ready: true,
  device: 'cpu',
  pipeline: '3dgrut',
  devices,
  engines: { trainers: [{ id: 'brush', available: true, devices: usable }], camera_methods: [] },
})

test('two cards of one kind are told apart, and devices that no engine can use are left out', () => {
  const computer = health([card(0, 'NVIDIA RTX 4090'), card(1, 'NVIDIA RTX 4090'), CPU], ['cuda:0', 'cuda:1'])
  const labels = ['Automatic', 'RTX 4090 (1)', 'RTX 4090 (2)']
  expect(allDeviceChoices(computer).map(({ label }) => label)).toEqual(labels)
  expect(deviceChoices(computer.engines!.trainers[0], computer).map(({ label }) => label)).toEqual(labels)
  expect(allDeviceChoices(health([CPU], ['cpu']))).toEqual([])
  expect(allDeviceChoices({ ...computer, devices: undefined })).toEqual([])
})

test.each([
  [{ device: 'cuda:0', device_name: 'NVIDIA RTX A3000 Laptop GPU' }, 'RTX A3000'],
  [{ device: 'cpu', device_name: 'Some CPU' }, 'Processor'],
  [{ device: 'cuda:0' }, 'NVIDIA graphics card'],
  [{ device: 'gpu:0', device_name: null }, 'Graphics card'],
  [{ device: 'unknown', device_name: null }, null],
])('%o was computed on %s', (metrics, words) => {
  expect(computedOn(metrics as JobMetrics)).toBe(words)
})
