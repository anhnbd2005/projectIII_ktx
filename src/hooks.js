import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

export function useResources(paths) {
  const [data,setData] = useState({});
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const reload = useCallback(async () => {
    try {
      setLoading(true);
      const entries = await Promise.all(paths.map(async p=>[p,(await api('GET',p)).items ?? (await Promise.resolve(null))]));
      setData(Object.fromEntries(entries));
      setError('');
    } catch(e) {setError(e.message);} finally {setLoading(false);}
  }, [paths.join('|')]);
  useEffect(()=>{void reload();},[reload]);
  return {data,loading,error,reload};
}
