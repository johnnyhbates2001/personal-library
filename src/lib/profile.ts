import { createContext, useContext } from 'react'

/** Opens your profile sheet (settings, the rarer tools, sign out) from any tab's avatar. */
export interface ProfileControl {
  open: () => void
}

export const ProfileContext = createContext<ProfileControl>({ open: () => {} })

export const useProfile = () => useContext(ProfileContext)
