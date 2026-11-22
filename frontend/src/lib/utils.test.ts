import { describe, it, expect } from 'vitest'
import { cn } from './utils'

describe('cn', () => {
  it('should return an empty string with no inputs', () => {
    expect(cn()).toBe('')
  })

  it('should return a single class with a single input', () => {
    expect(cn('single-class')).toBe('single-class')
  })

  it('should merge multiple classes with multiple inputs', () => {
    expect(cn('class1', 'class2', 'class3')).toBe('class1 class2 class3')
  })

  it('should handle falsy values gracefully', () => {
    expect(cn(false, 'class1', null, 'class2', undefined, 'class3')).toBe('class1 class2 class3')
  })

  it('should handle an empty string input', () => {
    expect(cn('', 'class1', '', 'class2')).toBe('class1 class2')
  })
})
