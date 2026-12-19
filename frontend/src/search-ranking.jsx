import { Select as AntSelect } from 'antd';

const normalize = value => String(value ?? '').trim().toLocaleLowerCase('uz');

export function searchRank(value, search) {
  const text = normalize(value);
  const term = normalize(search);
  if (!term) return 0;
  if (text === term) return 0;
  if (text.startsWith(term)) return 1;
  if (text.split(/\s+/u).some(word => word.startsWith(term))) return 2;
  return text.includes(term) ? 3 : 4;
}

export function rankSearchResults(items, search, getName = item => item.name) {
  if (!normalize(search)) return items;
  return items.slice().sort((a, b) => searchRank(getName(a), search) - searchRank(getName(b), search));
}

function optionText(option) {
  return option?.label ?? option?.children ?? option?.value ?? '';
}

export function searchOptionSort(a, b, { searchValue }) {
  return searchRank(optionText(a), searchValue) - searchRank(optionText(b), searchValue);
}

export function SearchSelect(props) {
  return <AntSelect {...props} filterSort={props.filterSort ?? searchOptionSort} />;
}
