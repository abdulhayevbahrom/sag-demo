import { Checkbox, Input, InputNumber, Radio } from 'antd';
import { formatNumberInput, parseNumberInput } from './number-format.js';

// Keep native form names and events so existing FormData-based submit handlers keep working.
export function FormInput({ type, ...props }) {
  if (type === 'checkbox') return <Checkbox {...props} />;
  if (type === 'radio') return <Radio {...props} />;
  if (type === 'hidden') return <input type="hidden" {...props} />;
  return <Input type={type || 'text'} {...props} />;
}

export function FormTextArea(props) {
  return <Input.TextArea {...props} />;
}

export function FormattedNumberInput({ onKeyDown, ...props }) {
  return <InputNumber {...props} controls={false} inputMode={props.inputMode ?? 'decimal'} formatter={formatNumberInput}
    parser={(value) => parseNumberInput(value).replace(/[^0-9.-]/g, '')}
    onKeyDown={(event) => {
      onKeyDown?.(event);
      if (!event.defaultPrevented && !event.ctrlKey && !event.metaKey && event.key.length === 1 && !/[0-9.,\- ]/.test(event.key)) event.preventDefault();
    }} style={{ width: '100%' }} />;
}
