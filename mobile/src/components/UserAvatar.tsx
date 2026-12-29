import React, { useEffect, useState } from 'react';
import { Image, StyleProp, Text, View, ViewStyle } from 'react-native';

export interface UserAvatarProps {
  name?: string | null;
  avatarUrl?: string | null;
  size: number;
  backgroundColor?: string;
  textColor?: string;
  borderWidth?: number;
  borderColor?: string;
  borderRadius?: number;
  fontSize?: number;
  fontFamily?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  name,
  avatarUrl,
  size,
  backgroundColor = '#2563EB',
  textColor = '#FFFFFF',
  borderWidth = 0,
  borderColor = 'transparent',
  borderRadius,
  fontSize,
  fontFamily = 'Outfit_700Bold',
  style,
  testID,
}) => {
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [avatarUrl]);

  const resolvedRadius = borderRadius ?? size / 2;
  const resolvedFontSize = fontSize ?? Math.max(9, Math.round(size * 0.4));
  const initial = (name?.trim()?.[0] ?? '?').toUpperCase();
  const showImage = Boolean(avatarUrl && avatarUrl.trim().length > 0 && !imageError);

  return (
    <View
      testID={testID}
      style={[
        {
          width: size,
          height: size,
          borderRadius: resolvedRadius,
          backgroundColor,
          borderWidth,
          borderColor,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {showImage ? (
        <Image
          testID={testID ? `${testID}-image` : undefined}
          source={{ uri: avatarUrl as string }}
          style={{ width: '100%', height: '100%' }}
          resizeMode="cover"
          onError={() => setImageError(true)}
        />
      ) : (
        <Text
          style={{
            fontFamily,
            fontSize: resolvedFontSize,
            color: textColor,
          }}
        >
          {initial}
        </Text>
      )}
    </View>
  );
};
