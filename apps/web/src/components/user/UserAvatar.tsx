import Avatar from '@mui/material/Avatar';
import { SxProps } from '@mui/system';
import {IUser} from 'herp-types/src/dataTypes';

type Props = {
    user: IUser;
    className?: string;
    sx?: SxProps;
};

export default function UserAvatar(props: Props) {
    const { user } = props;

  
  return <Avatar 
        {...props}
        src={user.avatar}
    >
        {user.realName[0].toUpperCase()}
    </Avatar>
}