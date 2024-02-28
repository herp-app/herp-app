import {render} from '@testing-library/react'
import TestInitializer from '../TestInitializer';

const customRender = (node: any, options?: any) => {
  return render(node, { wrapper: TestInitializer, ...options },
  )
}

// re-export everything
export * from '@testing-library/react'

// override render method
export {customRender as render}