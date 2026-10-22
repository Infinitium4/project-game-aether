-- Keep historical results and extend the existing constraints for four-player squads.
ALTER TABLE match_results DROP CONSTRAINT match_results_squad_size_check;
ALTER TABLE match_results ADD CONSTRAINT match_results_squad_size_check CHECK (squad_size BETWEEN 1 AND 4);
ALTER TABLE match_results DROP CONSTRAINT match_results_team_count_check;
ALTER TABLE match_results ADD CONSTRAINT match_results_team_count_check CHECK (team_count BETWEEN 2 AND 255);
ALTER TABLE match_participants DROP CONSTRAINT match_participants_team_id_check;
ALTER TABLE match_participants ADD CONSTRAINT match_participants_team_id_check CHECK (team_id BETWEEN 1 AND 255);
