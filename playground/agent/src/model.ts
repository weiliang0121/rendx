import { API_PATH } from './protocol';

// 专项页只探测模型是否可用，避免加载自由绘图的会话校验与复算。
export async function getModel() {
  if (!import.meta.env.DEV) return null;
  try {
    const response = await fetch(API_PATH);
    const data = await response.json();
    return response.ok && typeof data.model === 'string' ? (data.model as string) : null;
  } catch {
    return null;
  }
}
