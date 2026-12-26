import { render } from 'preact'
import { Client } from '../ui/client'
import { Quick } from './Quick'

render(<Quick client={new Client()} />, document.body)
