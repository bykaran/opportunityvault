import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const hasSupabase = Boolean(url && key && !url.includes('YOUR_PROJECT') && !key.includes('YOUR_SUPABASE'));
export const supabase = hasSupabase ? createClient(url!, key!) : null;

export type Opportunity = {
  id: string;
  title: string;
  institution: string;
  category: string;
  location: string;
  deadline: string;
  status: string;
  source_url: string;
  description: string;
  created_at: string;
};

export const starterOpportunities: Opportunity[] = [
  { id: 'demo-1', title: 'PhD in AI-Driven Materials Design', institution: 'Technical University of Denmark', category: 'PhD', location: 'Lyngby, Denmark', deadline: '2027-02-15', status: 'Interested', source_url: 'https://www.dtu.dk/english/about/job-and-career', description: 'Explore machine learning methods for accelerating the discovery and design of advanced materials.', created_at: new Date().toISOString() },
  { id: 'demo-2', title: 'Research Assistant — Energy Storage', institution: 'Aarhus University', category: 'Research job', location: 'Aarhus, Denmark', deadline: '2027-01-20', status: 'Preparing application', source_url: 'https://www.au.dk/en/', description: 'Research role focused on electrochemical energy storage and materials characterisation.', created_at: new Date().toISOString() },
  { id: 'demo-3', title: 'Postdoctoral Researcher in Computational Mechanics', institution: 'RWTH Aachen University', category: 'Postdoc', location: 'Aachen, Germany', deadline: '2027-03-01', status: 'Saved', source_url: 'https://www.rwth-aachen.de/', description: 'Develop computational methods for understanding the mechanical response of advanced materials.', created_at: new Date().toISOString() },
  { id: 'demo-4', title: 'Materials R&D Graduate Programme', institution: 'Vestas', category: 'Industry job', location: 'Aarhus, Denmark', deadline: '', status: 'Saved', source_url: 'https://www.vestas.com/', description: 'Graduate opportunity in product development and materials engineering.', created_at: new Date().toISOString() },
];
