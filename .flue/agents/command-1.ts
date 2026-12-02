'use agent'
import { checkinTools } from '../tools/checkin'
import { firstOfficerTools } from '../tools/command'
import { CREW_DURABILITY, useCrewMember } from './use-crew-member'

export function Command1() {
	return useCrewMember('command-1', {
		database: false,
		tools: (run) => [...firstOfficerTools(), ...checkinTools(run)],
	})
}

Command1.agentName = 'command-1'
Command1.durability = CREW_DURABILITY
